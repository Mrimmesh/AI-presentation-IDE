# Thapathali — Frontend Development Guide

**Role:** Frontend product experience, React editor, interaction design, visual rendering, and UI quality.
**Repository:** `Mrimmesh/AI-presentation-IDE`
**Read first:** [TEAM.md](./TEAM.md), [PROGRESS.md](./PROGRESS.md), then this guide.

## Product direction

Present Studio is an AI-native presentation development environment, not a conventional slide editor with a chatbot bolted on. External agents (Copilot, Codex, Claude Code, Gemini, or others) use their own native file tools to build and edit project files. The app is the shared workspace to inspect, preview, edit, validate, and present those projects.

Keep the product model-independent. Do not add a required Gemini API or any other single-provider dependency.

## Your exclusive ownership

You own:
- `src/**`
- Frontend/UI tests
- Frontend-specific documentation and assets

You must not edit:
- `vite.config.ts`
- `engine/**`
- `project/**` schemas or backend contract files
- Backend tests or Mrimmesh's work log

Do not modify API shapes or Vite behavior. When the frontend needs a backend change, open an issue and describe the current shape, required shape, reason, and acceptance test. Mrimmesh owns the implementation of backend changes.

## Current UI baseline

The React 18 + TypeScript + Vite UI currently provides:
- Slide list and 16:9 canvas preview.
- Basic element selection and text/geometry editing.
- Speaker notes, add-slide, JSON export, and presentation navigation.
- Basic initial loading and autosave.

Known gaps from the audit:
- Persisted project has five slides, but browser fallback has three.
- No SSE subscription is currently wired into the UI.
- Slide reorder, duplicate/delete, richer element creation, complete theme controls, and robust undo/redo are missing or incomplete.
- Cards and diagrams need deliberate visual renderers, not generic text fallbacks.
- The existing inspector and canvas need stronger editing states and responsive behavior.

Re-check the actual source before starting; do not assume this list is still current after another PR merges.

## Build priorities

### 1. Make project loading trustworthy
- Load the persisted project from `GET /api/project` when the local bridge is available.
- Use the fallback only when the bridge is unavailable, and label browser-only mode accurately.
- Never replace saved user content with demo starter data.
- Keep selection and active slide identity stable as slides are changed or reordered.
- Show clear loading, save, and error states.

### 2. Complete core slide editing
Prioritize in this order:
1. Reorder slides with keyboard-accessible controls (drag-and-drop may be added as a secondary interaction).
2. Duplicate and delete slides with confirmation/undo safeguards.
3. Add, select, edit, and delete supported elements.
4. Edit text, x/y/width/height, font size, colors, image references, and relevant theme tokens.
5. Render each supported type intentionally: eyebrow, title, subtitle, body, equation, cards, diagram, and image.
6. Add reliable undo/redo for meaningful editing operations.
7. Keep slide order, selection, notes, and inspector state consistent after every operation.

Do not add decorative buttons that do nothing. Each visible action must have a real implementation and error state.

### 3. Integrate external-agent and conflict workflows
The revision-aware backend contract is currently on the unmerged [PR #1 backend branch](https://github.com/Mrimmesh/AI-presentation-IDE/tree/backend/project-revision-store). Read [engine/API-CONTRACT.md on that branch](https://github.com/Mrimmesh/AI-presentation-IDE/blob/backend/project-revision-store/engine/API-CONTRACT.md). Coordinate with Mrimmesh before relying on it in `main`.

When the contract is merged:
- Keep the latest `_revision` from `GET /api/project`.
- Send `If-Match: "<revision>"` on every `PUT /api/project`.
- Replace the in-memory revision only after a successful save.
- Treat HTTP `409` as a conflict. Preserve unsaved local edits and do not auto-retry a stale snapshot.
- Subscribe to `/api/events` with `EventSource`.
- When an external file change arrives, mark the project as changed and offer a safe reload/reconcile flow. Never silently discard local edits or create a save/reload loop.

### 4. Product quality and usability
- Preserve the restrained dark IDE visual direction, compact controls, clear hierarchy, and a high-quality 16:9 stage.
- Make the editor usable on smaller screens without hiding essential actions.
- Provide accessible labels, focus states, keyboard navigation, and helpful empty/error states.
- Ensure the canvas scales while retaining slide aspect ratio.
- Consider mobile interaction explicitly; do not assume desktop hover behavior is available.

## Workflow

1. Read `TEAM.md`, this guide, the source, and the latest `progress/MRIMESH.md`.
2. Check open PRs and branch from the latest `main`; use `thapathali/<task>`.
3. Implement one coherent frontend milestone only inside `src/**` and frontend-owned files.
4. For backend needs, open a GitHub issue and wait for the API/engine owner to confirm the contract.
5. Run the available typecheck/build and UI tests. Add a UI test runner only after coordinating shared dependency changes.
6. Open a PR into `main`, link the issue, request Mrimmesh's review, and include screenshots or a short screen recording when useful.
7. Update `progress/THAPATHALI.md` and the summary in `PROGRESS.md` with exact files, commands, outcomes, and limitations.

## Definition of done

A feature is complete only when it works with real project data, survives reload, has useful failure/conflict handling, is keyboard-usable where relevant, and has repeatable verification. Do not substitute mock data or static controls for working functionality.
