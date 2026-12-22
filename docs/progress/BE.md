# Backend progress

## Current milestone

**B5/B7 — video verification and MCP server**

### Completed

- Added atomic video verification state updates and low-render enforcement.
- Added high-quality video render gating and scene/source/sceneClass verification reset behavior.
- Added conflict-safe expectedHash writes and refused build/cache, `.git`, and
  `node_modules` file writes.
- Added the stdio MCP server and all 19 registered tools.
- Added MCP tool descriptions, structured/error results, in-memory and stdio tests,
  and `backend/docs/MCP.md`.
- Added the MCP tool drift contract at `contract/mcp-tools.json`.

### Verification

- `npm --prefix backend run check` passed locally after the MCP implementation:
  typecheck, lint, build, and the Vitest-equivalent Node test suite.
- In-process MCP tests cover tool drift, project health, file reads, security
  denial, build waits, and low-then-high video verification.
- A stdio smoke test launches the CLI and lists tools/calls project_health.
- Mock video verification and source reset tests passed through both REST and MCP.

### Not verified

- Real LaTeX, matplotlib, Manim and FFmpeg render paths remain outside this milestone.
- Windows stdio launch, symlink behavior and real toolchain detection are unverified
  on this Linux host.
- CI workflow execution and PR merge status have not been inspected as a completed run.

## Previous milestone

**B3 — Job queue, diagnostics, build cache, and mock builders**

### Completed

- B0 contract was merged to `main` as PR #4, merge commit `44c256b`.
- B1 core services, path safety, wrapper generation, hashing, tests, and six-slide fixture are complete.
- Added a Fastify server with project open/create/read, file tree and validated file access, slide CRUD/reorder, diagnostics, and structured API errors.
- Added toolchain discovery through `where.exe`/`which` and `SLIDEFORGE_BUILDER` auto/real/mock selection.
- Added a named SSE event hub with disconnect cleanup and heartbeat handling.
- Added confined artifact reads, MIME types, and single byte-range support for MP4.
- Added `slideforge serve <projectPath>` and configurable `SLIDEFORGE_HOST`/`SLIDEFORGE_PORT`.
- Added OpenAPI response-schema validation to exercised JSON route tests, including the explicit 501 responses for future build/job/video/export milestones.
- Made the backend package self-contained with local TypeScript, Fastify, ESLint, and contract-test dependencies; `check` now runs typecheck, lint, build, and tests.
- Declared Node `>=20.19.0` for the supported ESLint 10 toolchain.
- Added strict TypeScript models and parsers for version 1 manifests and text/video slide metadata.
- Added project open/create/read/save services and slide create, duplicate, patch, delete, and reorder operations.
- Added project-relative path validation and an atomic Node filesystem store that rejects symlink paths and confines slide deletion.
- Added Beamer wrapper generation and stable SHA-256 input hashing.
- Added the six-slide Electromagnetic Induction fixture with Beamer, TikZ, matplotlib, and Manim sources.
- Added backend tests for project operations and rollback behavior, source preservation, path traversal/symlinks, hashing, wrapper generation, and fixture integrity.
- Added bounded LaTeX and Manim job lanes, an exclusive build-all lane, progress/log events, queued and running cancellation, and shutdown cleanup.
- Added project and slide diagnostics, build status tracking, SHA-256 source/template cache keys, cache hits, and stale-output detection.
- Implemented build, build-all, video-render, job-list/status/cancel, and diagnostics API routes.
- Added clearly labelled mock Beamer PDFs and mock MP4/poster artifacts. Mock outputs remain distinct from authored sources; high-quality video rendering requires verification.
- Added atomic binary artifact writes and an additive OpenAPI `BuildMetadata` schema.

### Verification

- `npm --prefix backend run check` — typecheck, lint, build, and 32 tests passed, including queue concurrency/cancellation, API schema checks, and mock PDF/MP4 artifact integration.
- `npm audit --prefix backend --audit-level=moderate` — no vulnerabilities found.
- CLI smoke test launched `node backend/.build/cli/main.js serve fixtures/demo-lecture`; `/api/project` returned the expected project and SIGTERM shut the server down cleanly.
- Live health probe found Python 3.12.3; LaTeX, Manim, and FFmpeg were missing, so builder mode reported `mock`.
- `node --test engine/*.test.mjs` — 5 existing tests passed.
- `npm run validate` — existing Present Studio starter project passed.
- Root `npm run build` — blocked because the root workspace dependencies are not installed (`tsc: not found`). Root setup is user-owned and was not changed.
- OpenAPI YAML parsed and all 76 local references resolved; all contract JSON parsed.
- Python fixture syntax parsed; Python modules were not imported or executed. `pdflatex`, Manim, and FFmpeg are unavailable, so those sources remain uncompiled/unrendered.
- Windows behavior is not verified in this Linux environment.

### Next

- Implement real LaTeX and Manim builders, video verification, and the PDF export pipeline. Real builder mode currently reports a clear job failure until those adapters are available; verification and export routes remain structured 501 responses.

## Known risks for local debugging

- The root is still the Present Studio app; root workspaces, `/frontend`, root `AGENTS.md`, and the `dev`/`check` scripts are user-owned setup and are not yet present. The root frontend production build therefore remains unverified here.
- The Node filesystem adapter is a small JavaScript boundary module with a TypeScript declaration; adapter behavior is covered by runtime tests, but its implementation is not statically typechecked.
- The filesystem adapter rejects existing symlinks and checks canonical paths, but filesystem races from a concurrent local process are not eliminated by path-based Node APIs.
- Failed slide creation or duplication preserves incomplete files and reports their location rather than recursively deleting data another local process may have added.
- Real LaTeX, matplotlib, and Manim builder paths, video verification, file watching, PDF export, and the MCP server are not implemented yet. Mock video generation uses the bundled FFmpeg binary.
- Toolchain detection and path handling have not been verified on Windows. Real builder and export paths remain unimplemented or unverified.
- ESLint currently covers the new server/CLI code and API tests; pre-existing lint findings in the older core modules were not changed as part of B2.
