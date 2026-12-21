# Present Studio MCP server

A read-only MCP interface for external coding agents. It intentionally exposes presentation-aware inspection rather than arbitrary filesystem writes; use your agent's native file tools to edit the project files.

## Start

From the repository root:

```bash
npm install
npm run mcp
```

The server uses stdio. Do not run it in a terminal where its stdout is being used for ordinary logs. Set `PRESENT_PROJECT_DIR` if the project folder is not `./project`.

## Tools

- `inspect_deck`: ordered slide outline and element counts.
- `inspect_slide`: slide source code, language, rendered-media reference, notes, and preserved legacy metadata by stable id.
- `get_theme_tokens`: active design tokens and typography.
- `get_symbols_dag`: shared symbol registry.
- `validate_deck`: unsafe/missing source files and media, unsupported languages, legacy element bounds, duplicate IDs, and missing content.

## Project validator

Run `npm run validate` to validate the complete project structure, including required manifests, JSON shapes, theme tokens, symbol IDs, slide directories and files, element IDs/types/geometry, and local image asset references. The command prints a JSON report and exits non-zero when errors are found. Regression tests are available with `node --test engine/validate-project.test.mjs`.

The server is read-only by design. The agent edits `project/deck.json`, `project/theme.json`, `project/symbols.json`, and `project/slides/<slug>/slide.json` using its native file tools. The Vite bridge watches these files and reloads the browser preview.

When running `npm run dev`, the local bridge provides `GET /api/project`, validated `PUT /api/project`, and an SSE stream at `/api/events`. Project writes are capped at 5 MB and validate slide/element IDs and numeric geometry before saving. External file changes are sent to the browser; if the UI has pending local edits, it pauses autosave and requires an explicit reload choice rather than replacing those edits.

The source workbench stores code in separate slide source files and records the filename and editor language in `slide.json` as `sourceFile` and `sourceLanguage`. The bridge returns the file contents as `source` to the browser and atomically writes changes back to the source file. Existing generated media should be stored separately in `project/assets/` and linked with the slide's `renderedMedia` filename. The bridge serves image and common video MIME types (including byte-range requests for playback), but it does not execute or render source code. Renderer adapters are a separate future workstream; never claim rendering support until a real adapter and tests exist.
