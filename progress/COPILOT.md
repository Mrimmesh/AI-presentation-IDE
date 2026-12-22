# Copilot Work Log

**Owned area:** SlideForge backend, shared contract, CI and project progress.

## Current status
- [x] Repository audit and ownership split.
- [x] Expanded project validator to cover manifests, theme, symbols, slide files, element data, and assets.
- [x] Added validator regression tests.
- [x] Fixed SSE event framing in the Vite bridge.
- [x] Added GitHub Actions checks for tests, validation, and production build.
- [x] Complete P1 implementation and local backend verification.
- [x] Inspect passing P1 Ubuntu/Windows CI and merge PR #6 into `main`.
- [x] Complete P2 root workspaces, legacy archive, and frontend F0/F1 foundation.

## Work entries

### 2026-12-21 — Repository audit and agent handoff
- Inspected README.md, package.json, CHANGELOG.md, vite.config.ts, engine/README.md, engine/mcp-server.mjs, engine/validate-project.mjs, project manifests, theme, symbols, and five slide JSON files.
- Confirmed baseline: React/Vite UI, local project bridge, read-only five-tool MCP server, CLI validator, five-slide persisted deck.
- No code implementation or tests claimed in this entry.

### 2026-12-21 — Validator, SSE, and CI milestone
- Updated `engine/validate-project.mjs` to check required project files, JSON object shapes, manifest metadata, theme color tokens, symbol IDs, slide IDs/directories, slide JSON, element IDs/types/geometry, and local image asset references.
- Added `engine/validate-project.test.mjs` with cases for a valid project, missing required file, path traversal, duplicate IDs, and malformed JSON.
- Fixed the Vite SSE response delimiters so events are sent with actual newline framing rather than literal backslash-n characters.
- Added `.github/workflows/ci.yml` to run validator tests, starter-project validation, and the production build on pushes and pull requests.
- Commits: validator `03e2c1c`; tests `9e7c040`; SSE fix `568b7ac`; CI `c2d4c18`.
- Validation status: code and workflow are pushed. GitHub Actions had not returned a visible run at the time of this update; do not treat tests/build as passed until a run is inspected.
- Remaining limitation: filesystem bridge write safety and external-edit conflict handling still need a dedicated milestone.

## P1 — Backend hardening and CI

### Done

- Added `docs/FRONTEND_SPEC.md` from the frontend section of the build pack for
  later frontend milestones.
- Routed MCP reads and listings through the project storage layer and added an
  ESLint import guard that forbids direct filesystem imports outside storage.
- Bound video verification to the named scene path, scene content and scene
  class; stale renders cannot be verified and queued high-quality jobs recheck.
- Kept automatic builder selection in mock mode until real builders exist, and
  report the active mode reason through REST and MCP health.
- Added backend Ubuntu/Windows Node 20 CI and regression coverage for symlink
  denial, concurrent writes, cancelled child processes and interrupted atomic
  writes.

### Verification

- `npm run check` in `backend/` passed typecheck, lint (including the full-source
  filesystem-import guard), build and all 43 Node tests:
  `# tests 43`, `# pass 43`, `# fail 0`, `# skipped 0`.
- In-process MCP and REST tests prove symlink reads/writes are rejected;
  concurrent MCP writes leave one complete payload.
- Video tests cover stale source, renamed scene, changed scene class, queued
  high-render revalidation, and low → verify → high mock rendering.
- A child-process cancellation test waits for process exit; atomic-write
  process crash after temp write leaves the previous file intact.
- Auto builder mode remains `mock` even when every tool is reported present.

### Not verified and why

- P1 GitHub Actions run 51013228061 passed on both Ubuntu and Windows; local execution here is Linux.
- Real builder and OS-specific symlink paths are outside P1.
- Windows symlink creation may be skipped when the host denies it; skip
  messages identify the reason.

### Known risks for local debugging

- Windows CI may skip symlink tests where the host denies symlink creation;
  those skips include a visible reason.
- Real LaTeX and Manim remain unimplemented, so auto mode intentionally stays
  on mock even when the tools are installed.

## P2 — Root workspace, legacy archive, frontend foundation (F0 and F1)

### Done

- Added root npm workspaces for `backend` and `frontend`, cross-platform root
  scripts, and a Node launcher that builds the backend, copies the demo fixture
  to a temporary directory, starts mock backend on port 4317, waits for health,
  then starts the live-API frontend on port 5173. Temporary project data is
  removed when the dev processes stop.
- Moved the retired Present Studio source, engine, fixture project, Vite setup,
  and related configuration into `legacy/`; documented that it is archived.
  Updated the existing CI workflow to run root checks on Ubuntu and Windows,
  without running legacy checks.
- Added the React/strict-TypeScript frontend foundation, API client interface
  with HTTP and mock implementations, design tokens and themes, accessible UI
  primitives, kitchen sink, welcome page, resizable shell, command palette
  skeleton and generated OpenAPI types.
- Added live-backend Playwright coverage and screenshots for welcome and shell
  in both themes under `docs/progress/screens/`.
- Updated MCP setup guidance to use a copy of the demo, documented that mock
  builds do not validate LaTeX or Manim, added VS Code `servers` configuration,
  and covered the `read_file` SHA-256 → `write_file.expectedHash` workflow.
- Fixed ffmpeg toolchain detection to use the executable's supported
  `-version` flag. The local MCP stdio smoke test exposed that
  `ffmpeg --version` fails on the available Linux ffmpeg.
- Marked `contract/requests/be-001.md` done. The repository had no root
  `AGENTS.md`; P2 required leaving shared rules and other contract files
  unchanged, apart from the requested completion note.

### Verification

- `npm ci` completed with 508 packages added and zero reported vulnerabilities.
- `npm run check` passed backend typecheck, lint, build and 43 tests; frontend
  typecheck, 10 tests and production build also passed.
- `npm run test:e2e --workspace @slideforge/frontend` passed 2 Playwright tests
  through the root dev launcher. The test confirmed the live backend returned
  the six-slide demo and reported mock builder mode.
- `npm audit --audit-level=high` reported zero vulnerabilities.
- Placeholder PDF, MP4 and poster assets are all smaller than 200 KB.

### Not verified and why

- P2 GitHub Actions on Ubuntu and Windows have not run yet; inspect both before
  merging the P2 pull request.
- Native Windows execution was not available locally. The CI matrix is the
  required Windows verification.

### Known risks for local debugging

- Real LaTeX and Manim builders are not implemented; mock output is placeholder
  output and does not validate those sources.
- The frontend is limited to P2 F0/F1; editing, preview, presenter and export
  workflows are reserved for later milestones.
- Windows process shutdown, filesystem path handling and symlink behavior still
  require the P2 Windows CI run and user testing.
