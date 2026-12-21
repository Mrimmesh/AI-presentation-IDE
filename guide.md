# Copilot Guide — Present Studio

**Role:** Backend, project infrastructure, MCP, validation, and rendering/QA foundations.
**Repository:** Mrimmesh/AI-presentation-IDE
**Read first:** PROGRESS.md, GEMINI.md, and this file.

## Product direction

Present Studio is a **code-first presentation workbench**, not a Canva-style slide editor or a one-click slide generator. Presentations are authored as source files—LaTeX, Python, JavaScript/Three.js, HTML, and data-analysis code—with external coding agents using their native file-editing tools. The app supplies project management, source editing and inspection, validation, and display/playback of generated media.

Do not add manual canvas editing, draggable text boxes, geometry inspectors, or PowerPoint-style authoring. Legacy element data may remain for compatibility, but it is not the authoring interface. Keep source files separate from generated media. Source execution/rendering is not implemented unless a tested renderer is explicitly added; showing source code or playing an existing video does not mean the app generated it. Keep the product model-independent.

## Verified repository baseline

- React 18 + TypeScript + Vite UI in `src/` provides source-file navigation/editing, slide ordering, notes, save/conflict feedback, and a separate pane for referenced generated image/video assets.
- `vite.config.ts` exposes `/api/project`, `/api/assets`, and external file-change SSE at `/api/events`.
- Project files include project/deck/theme/symbol manifests and source/metadata per slide.
- `engine/mcp-server.mjs` provides read-only presentation inspection and validation tools. Keep it read-only unless a clear project-confined security and atomicity design is approved.
- `engine/validate-project.mjs` validates project structure and references.
- **No source-code execution or renderer is implemented.** Do not claim LaTeX/Python/Three.js rendering, video generation, or visual QA unless implemented and tested.

## Your exclusive ownership

You own:
- vite.config.ts
- engine/**
- project/** schemas and data contracts (do not redesign starter slide content without a reason)
- Backend/engine tests and documentation
- mcp.config.example.json

You must NOT edit:
- src/** (Gemini owns the UI)
- GEMINI.md
- Gemini's progress log

Do not change shared UI/backend contracts without documenting the change in PROGRESS.md and notifying Gemini. Avoid changing package.json or shared TypeScript types without first recording the intended contract and waiting for the UI agent to acknowledge it.

## Your workstream

### 1. Filesystem bridge reliability
Audit and improve the existing Vite bridge:
- Validate incoming project payloads before writing.
- Keep all paths confined to the project root.
- Use atomic writes and preserve stable slide IDs/directories where possible.
- Avoid silently losing unknown project metadata or stale slide content.
- Handle malformed JSON, file watcher errors, shutdown, and concurrent external edits.
- Ensure the SSE stream emits valid newline-newline event framing and useful change events.
- Do not silently overwrite an external edit made while an app save is pending.

### 2. Project validation
Extend npm run validate to check the project manifest, deck, theme, symbols, slide files, element IDs/types/geometry, and referenced assets. Distinguish errors from warnings. Invalid or missing project files must produce useful messages and a non-zero exit code.

### 3. MCP
Keep the MCP interface presentation-aware and strict. Read-only inspection is acceptable for the first milestone; do not add write tools unless there is a clear security, validation, and atomicity design. Never expose arbitrary filesystem access. Keep protocol output on stdout and diagnostics on stderr.

### 4. Rendering and QA foundations
Audit what is actually present before adding dependencies. Preserve source files separately from generated media. Propose a modular path for tested browser rendering and Playwright visual QA. Implement a small tested milestone rather than claiming Manim, Matplotlib, FFmpeg, Python, or 3D support before it exists.

## Required workflow

1. Read the current files and the latest Gemini progress log.
2. Work only inside your ownership area.
3. Before a shared contract change, document the proposed request/response shape in PROGRESS.md.
4. Implement one coherent milestone.
5. Run relevant tests, npm run validate, and npm run build when the environment permits.
6. Record exact files changed, commands run, pass/fail results, and limitations in progress/COPILOT.md.
7. Commit your work on a dedicated branch and open a PR; do not force-push or overwrite Gemini's branch.
8. After Gemini reports completion, inspect the integration, resolve contract mismatches in your own files, and record the handoff.

## Existing API contract (verify before changing)

- GET /api/project: returns the project object consumed by the React app.
- PUT /api/project: accepts a project object and persists project/theme/deck/slide JSON.
- GET /api/assets: lists image assets.
- POST /api/assets: stores an image payload.
- GET /api/assets/:filename: serves an asset.
- GET /api/events: intended SSE stream for external file changes.

If you change this contract, document the old and new shape, update the example/configuration, and notify Gemini before merging.

## Definition of done

The backend milestone is done only when the behavior is implemented, validated with repeatable tests, and accurately documented. A skipped test is not a passing test. Never claim a feature works solely because code was added.
