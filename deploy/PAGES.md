# Storyteller Pages production

This deployment supersedes the Nginx steps in OPERATIONS.md. It does not require Nginx or a long-running application backend. Target: https://archive.praysoftware.moe/trickcal/.

## Release contract

Use Node24 and the locked dependencies. Never commit game resources, private manifests, fingerprints, import journals, audit reports or credentials. Build and verify an independent release copy of the prepared resource pack before publishing. Original pack and unrelated working trees remain untouched.

The frontend Pages artifact contains UI code and data JSON under `/trickcal/`. A second pure-static Pages project, `trickcal-story-assets`, contains the versioned publication replica of the media pack. The separate projects stay below the Free-plan20,000-file limit. All media objects are also stored on PSS; this is an explicit static publication copy, not R2 migration or automatic upload tiering. A top-level 404 disables SPA fallback. Redirect rules preserve the player/probe `.html` URLs through internal rewrites and redirect `/trickcal` to `/trickcal/` with308. Missing JSON must return404. Hashed JS/CSS are immutable; HTML/JSON revalidate.

Only `/trickcal/media/*` enters a Pages Function. It delegates via the MEDIA service binding to `trickcal-story-media`, a Worker with no public workers.dev route. Full reads first use its internal cache and the fixed versioned Pages replica, with no storage credentials sent to the replica. The replica must match its expected content-derived Pages ETag and size. Missing/invalid replicas fall back to the fixed PSS origin only after reserving source budget. Cold Range requests use native PSS206; warmed full-object caches can serve ranges locally. Its private bundled manifest maps exact paths to immutable PSS file IDs; it is not an arbitrary URL or file-ID proxy. A dedicated read-only Go API key and Cloudflare Access Service Token are Worker Secrets. Original management gateway and CMS/R2 remain unchanged.

A required zone Cache Rule bypasses external CDN caching only for `(http.host eq "archive.praysoftware.moe" and starts_with(http.request.uri.path, "/trickcal/media/"))`. Rule ID: `283917928e504514bc91c476be68ea14`, name: `Storyteller media: enforce gateway before cache`. Preserve this rule: default extension-based edge caching was observed to return an old public response before cross-site/limiter checks. Client responses now also use private browser Cache-Control plus `Cloudflare-CDN-Cache-Control: no-store` and `CDN-Cache-Control: no-store`. Only the separate internal cache copy drops these directives and uses a public 24-hour TTL. The [Cloudflare cache documentation](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/) describes these targeted cache controls. Do not enable an external cache rule that overrides them.

The media Worker supports single-byte/suffix/open-ended ranges, HEAD, ETag conditions and correct inline MIME. It strips client credentials and all upstream diagnostic/auth headers, rejects cross-site browser embedding, and caches only validated full200 responses. Every request passes the regional IP limiter (6000/minute); every cache-miss GET atomically reserves both a request and its expected byte count. Limits default to50000 origin attempts and20GiB per UTC day. Reservations are not refunded on failures or disconnects. Budget failure rejects source access; setting either daily limit to0 disables PSS fallback; full GETs may still use valid CDN replicas, and cached full objects still serve ranges. HEAD/304 may use published metadata without origin access.

The cold-browser acceptance across11 episodes generated4650 media requests in one minute, so the media IP cap is6000/minute to leave room for legitimate asset bursts.

These limits protect the origin, not all Cloudflare invocation costs. Cache eviction and regional isolation can increase source reads. Full-file cache TTL is24hours, private browser caching uses immutable pool paths for one year and other media for one hour. Purge/redeploy when emergency withdrawal is required; retain published media for old pages and rollback.

## Build and validate

```sh
npm ci
npm test
STORY_BASE_PATH=/trickcal/ npm run build
TRICKCAL_RESOURCE_ROOT=/private/release/pack npm run dev -- --port 5195
# In a second terminal, using this exact pack and server:
npm run verify:site -- --pack /private/release/pack --url http://127.0.0.1:5195/trickcal/
node tools/smoke-test-site.mjs --url http://127.0.0.1:5195/trickcal/
npm run test:deployment
python tools/build-pages-release.py --dist dist --pack /private/release/pack --out .pages-build/site
```

The verifier modifies only the independent pack's catalog and private audit reports. Transfer media securely to a new private release directory on PSS. Generate a private inventory with exact path, size and SHA-256 for every media file; the importer verifies transferred bytes before calling the loopback storage API.

```sh
# On PSS, as agents; no credential arguments:
python3 import-media.py --resources /home/PSS/storyteller-releases/RELEASE/resources --inventory /home/PSS/storyteller-releases/RELEASE/media-inventory.json --output /home/PSS/storyteller-releases/RELEASE/manifest.json --release RELEASE
```

Local backups now reserve space before copying and deduplicate unchanged completed objects between verified snapshots, followed by another full verification. No links are made to live data. Databases and pending uploads remain independent.

The importer reads the existing server configuration, uses the trickcal-gateway write key, validates returned digests, deduplicates content and resumes its private JSONL journal. Copy the resulting manifest through SSH into ignored `deploy/media-worker/private/manifest.json`. Do not regenerate a different resource mapping under an existing immutable pool path.

## CDN replica

Real acceptance found a server egress bottleneck: one 5.4 MB font read in 0.01 s over loopback but roughly 54–81 s through Access and 71 s through SSH. QUIC also reported loss; the Tunnel now uses HTTP/2. The static replica removes this server uplink from normal playback reads rather than hiding the issue behind larger loading timeouts.

```sh
python tools/build-media-replica.py --pack /private/release/pack --manifest deploy/media-worker/private/manifest.json --out /private/release/media-pages
node tools/stamp-pages-replica.mjs --pack /private/release/pack --manifest deploy/media-worker/private/manifest.json
# Run in the generated media-pages directory, with no frontend Functions/config:
npx wrangler@4.98.0 pages deploy . --project-name trickcal-story-assets --branch storyteller
```

The Worker enables `global_fetch_strictly_public` and uses the custom replica domain `story-assets.praysoftware.moe`. This is necessary for service-bound requests to traverse the public Pages route; without it, internal fetches returned 522 and fell back to the slow storage uplink. A live 5.4 MB font read through the fixed gateway took about 3.2 s.

Only complete responses up to 8 MiB are cached. Replica streaming is wrapped in `FixedLengthStream` to enforce manifest size even when Pages omits Content-Length; incomplete or overflowing streams cannot become valid cache entries.

Stamping rechecks SHA-256 and records the exact Wrangler4.98 content hash used by Pages: BLAKE3(base64(file)+extension), first32 hex characters. The pinned build helper uses blake3-wasm2.1.5, matching Wrangler. ETag identity prevents a stale same-size replica from acquiring the manifest's approved SHA ETag. Verify the full media artifact before publishing; retain its versioned paths and deployment ID.

Large uploads can be partitioned by SHA into independent preview branches, then assembled with a final full-manifest deployment that reuses uploaded content. Only the final complete deployment is used as the replica production origin. Each project contains static files only; raw replica URLs can serve public game bytes without invoking the PSS gateway, and cannot access the PSS API or its credentials.

## Publish and rollback

Use pinned Wrangler4.98.0 for Pages CLI commands: the later4.171 CLI delegates Pages project creation into a Workers migration flow. Do not run that migration for this site.

```sh
npx wrangler@4.98.0 deploy --config deploy/media-worker/wrangler.toml
# Inject FILE_API_KEY (read-only), CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET as Worker Secrets.
cd deploy/pages
npx wrangler@4.98.0 pages deploy ../../.pages-build/site --project-name trickcal-storyteller --branch pages-preview
# After preview browser and HTTP checks pass:
npx wrangler@4.98.0 pages deploy ../../.pages-build/site --project-name trickcal-storyteller --branch storyteller
```

Production branch is `storyteller`; deployment is a verified direct upload because the game resource pack is intentionally outside Git. The Pages project has the MEDIA binding in both production and preview. Bind the custom domain only after preview passes; preserve unrelated DNS/routes. Verify308, JSON200/404, MIME, locale behavior, player navigation, representative rendering, audio user gestures and Range206. Keep previous frontend Pages deployment, replica Pages deployment/versioned media paths, media Worker version and private resource manifest as the rollback tuple. Never delete live/rollback media files.

## Catalog classification updates

A directory-only update does not require republishing unchanged media or changing Worker secrets. Run `tools/classify-test-catalog.py --research-root <research> --pack <private-pack> --write`, verify the corrected directory, then build a new frontend Pages artifact with that pack. Keep the admitted resource total separate from the visible story total: untitled interaction lines in category105 must not inflate affinity-story counts. The immutable original admission list is retained in audit/. Data JSON and its updated audit remain private release inputs, never Git content.
