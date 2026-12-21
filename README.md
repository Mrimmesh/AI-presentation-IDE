# Present Studio 0.3 — code-first presentation IDE

Present Studio is a local-first coding environment for presentation source and generated media. It is not a Canva-style slide designer: author LaTeX, Python, Three.js, HTML/SVG, or data-analysis code in the source workbench, then inspect generated media separately. The starter project includes source examples in LaTeX, Python, and Three.js.

The local filesystem bridge, MCP inspection server, and project validator let external coding agents work with the same project files. Follow the [Copilot guide](guide.md), [Gemini guide](GEMINI.md), and shared [progress board](PROGRESS.md) to keep workstreams aligned.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173.

## Useful commands

- `npm run validate` — validate the starter deck.
- `npm test` — run project-validator tests.
- `npm run mcp` — start the read-only MCP server for external coding agents.
- `npm run build` — type-check and build the app.

See `CHANGELOG.md` and `engine/README.md` for details. Known limitations are documented in this README and the project docs.

## Local project behavior

The `project/` directory is the source of truth when running `npm run dev`. The editor reads its manifest, ordered deck, theme, slide JSON, and referenced source files at startup. Each slide can point to a source file such as `main.tex` or `main.py` through `sourceFile`; `sourceLanguage` selects the editor language. A slide may reference generated media by asset filename using `renderedMedia`. Edits are validated and saved back to those files; writes use temporary files and atomic renames. The Vite bridge also watches the project directory and sends file-change events to the browser so edits made in VS Code or by an external coding agent refresh the workbench.

If files change while the editor has unsaved changes, autosave pauses and the editor keeps the in-memory edits. Choose **Discard edits and reload** to replace them with the current files on disk. Save errors remain visible. Project writes are limited to 5 MB per request, 500 slides, and 1,000 elements per slide.

If the local bridge is unavailable (including in a static/browser-only deployment), the editor opens the project files bundled at build time. Browser-only edits are not persisted; use **Export** to download the current project data. The bridge and filesystem watcher are development-server features, not a production hosting API.

## Current scope

Implemented today: code editing for LaTeX, Python, JavaScript/Three.js, HTML/SVG, JSON, CSS, Markdown, and plain text; source selection and ordering; notes; project JSON export; local project persistence and external file-change refresh; local image/video playback for generated media files; read-only MCP inspection with structured validation; and project validation with automated tests.

LaTeX, Python, Three.js, and data-analysis execution/rendering are **not implemented**. Add generated media under `project/assets/` with native filesystem tools and link it to a slide to preview/play it. The bridge supports byte-range video playback; it does not render source code or upload video. The MCP server intentionally does not write project files; external agents can use their native filesystem tools.

Also not implemented: a renderer pipeline, theme/component editing, undo/redo, and automated visual QA.