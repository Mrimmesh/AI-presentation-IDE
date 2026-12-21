# Gemini Guide — Present Studio

**Role:** Frontend product experience, React workbench, interactions, and UI testing.
**Repository:** Mrimmesh/AI-presentation-IDE
**Read first:** PROGRESS.md, guide.md, and this file.

## Product direction

Present Studio is a **code-first presentation workbench**, not a Canva-style slide editor or a one-click slide generator. Presentation content is authored as source files—such as LaTeX, Python, JavaScript/Three.js, HTML, and data-analysis code—and external coding agents use their native file-editing tools to build it.

The app provides the project workspace around that source: source-file navigation and editing, notes, project inspection, validation feedback, and a separate pane for generated media such as images and video. Do not add a drag-and-drop canvas, element geometry editor, or manual PowerPoint-style authoring flow. Preserve legacy slide data for compatibility, but do not make it the primary editing experience.

Keep the product model-independent. Do not add a Gemini API dependency or make Gemini the application's required AI provider. Do not claim that source execution or rendering exists unless it has been implemented and verified.

## Current implementation

The React 18 + TypeScript + Vite UI in `src/` is a source workbench. It loads slide source files and metadata through the local project bridge, supports slide navigation/reordering, edits source and notes, reports save/conflict state, and displays referenced generated image/video assets separately. Browser-only fallback behavior must remain explicit and must not claim filesystem persistence.

Source execution/rendering is not implemented. LaTeX, Python, JavaScript/Three.js, and other source code are edited as text; media playback displays existing generated assets and does not imply that Present Studio generated them.

## Your exclusive ownership

You own:
- `src/**`
- Frontend/UI tests and UI-specific documentation

You must NOT edit:
- `vite.config.ts`
- `engine/**`
- `project/**` data/schema files
- `guide.md`
- Copilot's progress log

Do not change backend API shapes or Vite behavior. If the UI needs a backend change, record the exact request in `PROGRESS.md` and `progress/GEMINI.md`; Copilot owns the backend change.

## Work priorities

1. Keep the interface compact and developer-oriented: source-file list, readable text editor, source language, notes, persistence/conflict feedback, and separate generated-media output.
2. Make navigation and source editing keyboard-accessible; keep selection valid after slide operations and prevent unsaved edits from being silently discarded.
3. Keep source files separate from generated media. Show supported media with appropriate playback/preview and useful missing-asset feedback.
4. Make validation and build status visible without inventing success states or decorative controls that do nothing.
5. Keep browser fallback behavior explicit and never imply it writes to the local filesystem.

Do not reintroduce manual slide-canvas editing, text-box placement, shape creation, or Canva/PPT-style inspector controls. Code and data files are the presentation authoring surface.

## Required workflow

1. Read the current source, `PROGRESS.md`, and the latest Copilot progress log.
2. Work only inside your ownership area.
3. Record any required backend contract changes in `PROGRESS.md` before depending on them.
4. Implement one coherent UI milestone using the real project data.
5. Run typecheck/build and relevant UI tests when the environment permits.
6. Record exact files changed, commands run, pass/fail results, and limitations in `progress/GEMINI.md`.
7. Commit on a dedicated branch and open a PR; do not force-push or overwrite Copilot's branch.
8. Verify integration against the actual backend implementation.

## Definition of done

A UI feature is complete only when it works with real project files, survives reload where persistence is available, handles errors without losing user data, and has been tested. Source display is not source rendering; playback of an existing asset is not a rendering pipeline.
