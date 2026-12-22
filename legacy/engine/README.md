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
- `inspect_slide`: complete editable slide JSON and speaker notes by stable id.
- `get_theme_tokens`: active design tokens and typography.
- `get_symbols_dag`: shared symbol registry.
- `validate_deck`: duplicate IDs, invalid geometry, out-of-bounds elements, empty text, and missing image assets.

## Project validator

Run `npm run validate` to validate the complete project structure, including required manifests, JSON shapes, theme tokens, symbol IDs, slide directories and files, element IDs/types/geometry, and local image asset references. The command prints a JSON report and exits non-zero when errors are found. Regression tests are available with `node --test engine/validate-project.test.mjs`.

The server is read-only by design. The agent edits `project/deck.json`, `project/theme.json`, `project/symbols.json`, and `project/slides/<slug>/slide.json` using its native file tools. The Vite bridge watches these files and reloads the browser preview.
