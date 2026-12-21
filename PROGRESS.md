# Present Studio — Parallel Development Progress

This is the shared status board. Detailed logs are kept separately so the two agents do not overwrite each other's updates.

- Copilot guide: guide.md
- Gemini guide: GEMINI.md
- Copilot work log: progress/COPILOT.md
- Gemini work log: progress/GEMINI.md

## Working agreement

1. Copilot owns backend/engine files as defined in guide.md.
2. Gemini owns frontend files under src/ as defined in GEMINI.md.
3. Neither agent edits the other's owned files or guide.
4. Both agents may read the entire repository.
5. Each agent commits to its own branch and opens a PR. Do not force-push.
6. Before starting a new milestone, fetch the latest main branch and inspect the other agent's latest progress log.
7. Record completed work only after implementation and tests. Include commit/PR links, exact files, commands, results, and known limitations.
8. If a cross-boundary change is needed, write a request here first. The owner of the affected files implements it.
9. Once both milestones are available, compare the actual API/data contracts, integrate, run full validation/build, and update this board.
10. Do not claim agents communicated or merged until there is a recorded handoff/PR review.

## Baseline audit — 2026-12-21

### Existing application
- React 18 + TypeScript + Vite editor with slide list, canvas, inspector, notes, add-slide, JSON export, and presentation navigation.
- Vite local project bridge with project, asset, and SSE endpoints.
- Five persisted slide JSON files plus project/theme/symbol manifests.
- Read-only MCP server with five inspection/validation tools.
- CLI project validator and GitHub Actions workflow for tests, validation, and build.

### Gaps observed in the baseline
- Browser fallback data has three slides, while the persisted project contains five.
- The frontend does not yet subscribe to the SSE endpoint or send revision preconditions.
- The UI has limited slide and element management.
- MCP tools remain read-only; agents use their native file tools to edit.
- No Manim/Matplotlib/FFmpeg renderer or Playwright visual QA pipeline was present in the baseline inspection.

## Parallel work allocation

| Workstream | Owner | Status |
|---|---|---|
| Revision-aware project persistence and stable slide paths | Copilot | Implemented; draft PR #1 open, CI green |
| Validator and engine regression tests | Copilot | 14/14 tests passing in GitHub Actions |
| Shared safe project loader for Vite and MCP | Copilot | Implemented on backend branch |
| MCP write tools, media renderer, visual QA | Copilot | Not started |
| React editor and slide-management improvements | Gemini | No implementation reported yet |
| If-Match, 409 conflict UX, SSE external-edit handling | Gemini | Contract ready; frontend integration pending |
| UI tests, responsiveness, accessibility | Gemini | Not started |
| Full integration and frontend/backend end-to-end test | Both | Pending |

## Frontend contract request — 2026-12-21

**Requesting owner:** Copilot (backend)

**Required frontend behavior:**
1. Read `_revision` from `GET /api/project` (also supplied as the ETag header).
2. Send `If-Match: "<revision>"` on every `PUT /api/project`.
3. Update the local revision only after a successful PUT.
4. Handle HTTP `409` as a conflict; preserve unsaved local edits and do not auto-retry a stale snapshot.
5. Subscribe to `/api/events` and surface a reload/reconcile state on external file changes.

Full shapes and example client code are in [engine/API-CONTRACT.md](./engine/API-CONTRACT.md). Requests without `If-Match` are temporarily supported for compatibility, but the response reports `conflictProtection: false`.

## Integration log

### Copilot backend milestone — 2026-12-21
- Added `engine/project-store.mjs`: common project reader, SHA-256 revision, stable slide-directory preservation, metadata preservation, staged writes with best-effort rollback, and stale revision rejection.
- Replaced the Vite project bridge persistence path with revision-aware `GET`/`PUT` behavior, ETags, `If-Match`, HTTP 409 conflicts, path-specific own-write filtering, and safer asset handling.
- Updated MCP to use the same safe project reader as the Vite bridge.
- Hardened validator asset path decoding and symlink checks.
- Added seven project-store tests and two validator security regressions; GitHub Actions reports 14/14 engine tests passing.
- Starter project validator: five slides, valid, zero errors, zero warnings.
- GitHub Actions PR run #7 passed all steps: dependency install, engine tests, project validation, and production build. The earlier run #6 caught a Vite regex syntax error; it was fixed in commit `716f89d`, and the subsequent run passed.
- Draft PR: [#1 — revision-safe local project persistence](https://github.com/Mrimmesh/AI-presentation-IDE/pull/1). It is open, unmerged, and `main` remains unchanged.
- See [Copilot work log](./progress/COPILOT.md) for exact file paths and commit references.

Gemini implementation has not yet been confirmed. This handoff is a request for Gemini to wire the frontend to the backend contract; do not record it as completed until frontend code and tests exist.
