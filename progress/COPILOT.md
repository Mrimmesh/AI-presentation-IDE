# Copilot Work Log

**Owned area:** `vite.config.ts`, `engine/**`, project/backend contracts, backend tests. Frontend files under `src/**` remain Gemini-owned and were not modified.

## Current status
- [x] Repository audit and ownership split.
- [x] Expanded project validator and regression suite.
- [x] Fixed SSE event framing.
- [x] Added CI workflow for tests, validation, and production build.
- [x] Implemented revision-aware project persistence and stable slide-directory mapping on `backend/project-revision-store`.
- [x] Shared safe project loader between Vite and MCP.
- [x] Documented the frontend `If-Match` / 409 / SSE contract.
- [x] GitHub Actions PR run #7 passed engine tests, project validation, and the production build.
- [ ] Integrate frontend revision/conflict/SSE handling after Gemini picks up the contract.

## Earlier milestone — 2026-12-21

- Repository audit confirmed React/Vite UI, local project bridge, read-only five-tool MCP server, CLI validator, and five persisted slides.
- Expanded `engine/validate-project.mjs` to check required manifests, JSON shapes, theme colors, symbol IDs, slide IDs/directories, slide JSON, element IDs/types/geometry, and local image asset references.
- Added `engine/validate-project.test.mjs`; fixed SSE framing; added `.github/workflows/ci.yml` for tests, validation, and build.
- Earlier commits on `main`: validator `03e2c1c`, tests `9e7c040`, SSE `568b7ac`, CI `c2d4c18`.
- At that time, no Actions result was visible; the build was not claimed as passed.

## Revision-safe filesystem milestone — 2026-12-21

Branch: `backend/project-revision-store`. Draft PR: [#1 — revision-safe local project persistence](https://github.com/Mrimmesh/AI-presentation-IDE/pull/1).

### Implementation
- Added `engine/project-store.mjs` for a shared project loader and writer used by the Vite bridge and MCP.
- Project revision is a SHA-256 digest over the four manifests, ordered slide JSON files, and local asset bytes.
- `GET /api/project` returns `_revision` and an ETag. `PUT /api/project` accepts `If-Match`, rejects stale writes with HTTP 409, and returns the next revision on success.
- Existing slide directories remain stable across reorder and title edits. Unknown manifest/deck/theme/slide metadata is retained. Removed slide folders are not deleted automatically.
- Multi-file writes are staged before replacement; `deck.json` is written last as the index/commit pointer, with best-effort rollback on a failed commit.
- Tightened directory/file/symlink checks and malformed asset URL handling. Asset writes use exclusive file creation. Own-write SSE suppression is tracked per relative path rather than one global timer.
- Updated `engine/mcp-server.mjs` to use the same safe project reader, so preview and MCP interpret the project layout consistently.
- Added `engine/project-store.d.mts` declarations for the bridge's `.mjs` imports.
- Added `engine/API-CONTRACT.md` as the frontend handoff. The older frontend remains compatible because PUTs without `If-Match` are still accepted but explicitly marked unprotected.

### Files changed on this branch
- `vite.config.ts`
- `engine/project-store.mjs`
- `engine/project-store.d.mts`
- `engine/project-store.test.mjs`
- `engine/mcp-server.mjs`
- `engine/validate-project.mjs`
- `engine/validate-project.test.mjs`
- `engine/README.md`
- `engine/API-CONTRACT.md`
- `PROGRESS.md`
- `progress/COPILOT.md`

### Commits
- Store module `671c66f`
- Store tests `1430e56`
- Type declarations `09f4df0`
- Vite bridge `aa4881d`
- MCP shared reader `fee4965`
- Validator hardening `74446f6`
- Validator security tests `51b30f0`
- Engine docs `b88472f`
- Frontend API handoff `7b749b8`
- Shared progress board `bebcd55`

### Validation
- `node --test engine/*.test.mjs`: **14/14 passing locally** (7 project-store tests and 7 validator tests).
- Starter project validator: **5 slides, valid, 0 errors, 0 warnings**.
- `node --check` passed for the project store and MCP server.
- GitHub Actions PR run #7 (`50832905645`) passed: npm dependency install, 14/14 engine tests, starter-project validation (5 slides, 0 errors, 0 warnings), and `npm run build`. Run #6 identified a malformed `If-Match` regex; it was corrected in commit `716f89d`, and run #7 passed all checks. The production build is now verified in CI.

### Frontend handoff requested
Gemini should read `engine/API-CONTRACT.md`, then update `src/**` to keep the loaded revision, send `If-Match` on every save, preserve local edits on 409, and subscribe to `/api/events`. No Gemini implementation or acknowledgement has been observed yet. The PR remains draft and unmerged pending frontend adoption/review.
