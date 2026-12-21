# Present Studio project engine

The backend keeps the project folder as the source of truth. External coding agents can inspect the same project files through MCP and edit them with their native filesystem tools.

## Start

From the repository root:

```bash
npm install
npm run dev
npm run mcp
```

The MCP server uses stdio. Keep its stdout reserved for MCP protocol messages. Set `PRESENT_PROJECT_DIR` when the project folder is not `./project`.

## MCP tools

- `inspect_deck`: ordered slide outline and element counts.
- `inspect_slide`: complete editable slide JSON and speaker notes by stable id.
- `get_theme_tokens`: active design tokens and typography.
- `get_symbols_dag`: shared symbol registry.
- `validate_deck`: slide/element IDs, geometry, empty content, and image asset references.

## Local project API

The Vite development bridge exposes `GET /api/project`, `PUT /api/project`, `GET/POST /api/assets`, and `GET /api/events`.

`GET /api/project` returns the existing editor snapshot shape plus `_revision`. The same revision is sent as an `ETag` response header. The revision is a SHA-256 digest over the four project manifests, ordered slide JSON files, and local asset bytes.

For conflict-protected saves, send `If-Match: "<revision>"` with `PUT /api/project`. A stale save returns HTTP `409` with `conflict: true` and the latest revision. A successful save returns a new `_revision` and `ETag`, the slide count, preserved directory count, and `conflictProtection: true`. Requests without `If-Match` remain accepted for compatibility with the older editor, but are explicitly reported as unprotected.

The project store preserves stable slide directories across reordering and title changes, retains unknown project/deck/theme metadata, refuses duplicate slide IDs and unsafe paths, stages file changes before committing, and writes `deck.json` last as the project index. Removed slide folders are retained rather than deleted, to avoid discarding user assets or history.

The `/api/events` SSE stream emits `external: true` events for project files changed outside the bridge. Bridge-originated writes are filtered per path, not with a global suppression timer.

## Validation and tests

Run `npm run validate` for a JSON report over manifests, theme tokens, symbols, slide files, element IDs/types/geometry, and local assets. Run all engine regression tests with:

```bash
node --test engine/*.test.mjs
```

The backend suite covers stable folder preservation, stale revision rejection, metadata preservation, unsafe paths/symlinks, malformed asset URLs, and validator behavior. The frontend must retain the latest `_revision`, send it in `If-Match`, update it only after a successful save, and handle `409` without silently retrying or discarding local edits. See `engine/API-CONTRACT.md`.
