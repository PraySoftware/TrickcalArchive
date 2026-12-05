# Storyteller Pages Release Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to execute continuously; final fresh-context review.

**Goal:** Publish and verify the approved Storyteller site on Pages with protected PSS media.
**Architecture:** Pages static UI/data plus same-origin published-media route, fixed Access/Tunnel origin and server-side credentials. Private per-release manifest maps paths to immutable file IDs. Reuse the existing storage service without changing CMS/R2.
**Tech Stack:** Node24/Vite/Pixi/Spine, Pages, Workers/SQLite DO/rate limit, Go/SQLite PSS.
**Spec:** ../specs/2026-12-05-pages-release.md

## Global constraints
- /trickcal/ base; no Nginx, game-resource network acquisition, private audits or resource bytes in Git.
- Exact accepted resource/version closure; retain releases for rollback; no arbitrary proxy.
- Credentials never printed or committed; no browser credentials.

## Review focus
- JSON404, encoded paths and traversal, scripts in media, wrong Content-Type and Range/header leaks.
- Invalid requests/cache hits cannot bypass limiter; budget0 serves validated CDN/full cache only; failures do not contact origin.
- Cached partials/conditional responses cannot poison full file; version mapping never mixes releases.
- Reused upload IDs must match content digests; interrupted import resumes without duplicates.
- Pages clean URLs must preserve the player's expected iframe navigation and queries.

## Task1 — Release validation and packaging
- [x] Copy private resources into new release directory; unit/build; verify full copy and smoke.
- [x] Assemble Pages UI/data and strict routing/headers; tests for layout and missing paths.

## Task2 — Published media and resumable import
- [x] Add failing tests for path/method allowlists, MIME, Range/cache and budget.
- [x] Implement restricted media route and private release manifest; local tests/typecheck/build.
- [x] Transfer and import media via local authenticated Go API, verify hashes and persist import journal.

## Task3 — Cloudflare deployment
- [x] Read existing Pages/DNS/routes; obtain scoped Pages permission if missing.
- [x] Deploy preview, media route and credentials, validate preview before domain switch.
- [x] Attach domain/path preserving unrelated content; verify protection, cache-only and full browser behavior.

## Task4 — Review and delivery
- [x] Independent final code/security review and necessary fixes.
- [x] Record source/deployment identities, tests and rollback steps in deploy/RELEASE-2026-12-05.md; deliver the verified release to the storyteller branch.
