# Storyteller Pages release

Approved: Cloudflare Pages frontend and data JSON; PSS media served on same-origin `/trickcal/media/*`; no Nginx, CMS or R2 migration. Target `https://archive.praysoftware.moe/trickcal/`. Source `storyteller` commit 3f0b4ecbdbd358300ae8f90ffcd8e80e8dd0d406. Keep game resources and audit artifacts outside Git. Never download game resources online.

Publish only a freshly verified admission catalog. Use independent immutable release copies, retain old deployments and media mappings for rollback. Root 404 disables Pages SPA fallback; `/trickcal` redirects308 with query intact. Correct MIME, inline media, Range206, HEAD and conditional reads required.

Media route accepts only GET/HEAD and exact published manifest paths, never arbitrary source URLs or file IDs. Credentials stay server-side. Rate limiting, atomic daily origin budget, cache, sanitized errors and closed failure behavior required. Pages/Worker/DNS changes must preserve unrelated routes.

Acceptance: full prepare-package verify, unit/build/publication audit and smoke, catalog/admission counts equal; four locales, preference persistence, playback/back/forward, representative presentation paths, no unhandled errors/resource404; actual user-gesture audio, Range206, missing JSON404, unknown assets404, rejected methods and traversal blocked; rollback retained.

Production ruling: measured PSS outbound bandwidth makes cold35MB font loads exceed the playback deadline. Keep PSS storage/backups and add an explicit versioned static Pages media replica on a second project. Exact published full GETs may read this fixed CDN without PSS secrets; expected content-derived replica ETag and size must match. Cold Range and fallback remain on PSS with atomic quotas. Publish the complete replica before enabling it; no partial publication or R2 changes.
