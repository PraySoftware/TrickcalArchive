# Test Wrapper Implementation Plan

> For agentic workers: use superpowers:executing-plans for this already authorized task.

Goal: categorized test launcher, explicit player inputs, /trickcal deployment and automated admission.
Architecture: wrapper owns language/fullscreen/navigation; independent player accepts data paths; private resources remain external.
Stack: existing TypeScript/Vite/Pixi, Python preparation and headless Playwright.
Spec: docs/TEST_SITE_DESIGN.md.

1. Add failing contracts for language selection, explicit player options and subpath URL rebasing; implement and run unit checks.
2. Add categorized launcher and iframe player entry; test keyboard, browser languages, manual selection, history/back and fullscreen fallback at /trickcal/.
3. Automate candidate preparation and per-asset/per-episode checks; generate catalog only from accepted candidates. Preserve rejected reasons and reproducible reports.
4. Build production files, test them with external resource directory under /trickcal/, check all requests remain within mount; verify representative/full batch programmatically.
5. Write deploy/OPERATIONS.md with exact artifact paths, commands, Nginx snippet, checks and rollback; publish only code/docs, not resources.

Global constraints: no changes to audio player; no browser-language inference inside core; no game assets in Git; no remote deployment claimed before performed.

Completed: contracts, wrapper, private batch preparation/admission, production-subpath verification, operations handoff. All 2,576 candidates processed; final counts and evidence are in docs/TEST_SITE_STATUS.md.
