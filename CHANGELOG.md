# Changelog

## Unreleased
- Replaced the manual slide canvas/element editor with a code-first source workbench and an honest rendered-media preview pane.
- Added real per-slide `.tex`, `.py`, and `.js` source files, language metadata, and LaTeX, Python, Three.js, and data-analysis examples; legacy element data remains preserved but is no longer a visual authoring surface.
- Added safe local image/video previews, including byte-range support for browser video playback; source-code execution/rendering remains explicitly unsupported.
- Clarified the shared Copilot/Gemini guides to prevent future Canva-style UI work and cross-workstream file conflicts.
- Load the browser-only fallback from the actual project files instead of a separate hardcoded sample deck.
- Refresh the preview from external project-file changes over a working SSE connection, while preserving unsaved browser edits and surfacing save errors.
- Validate and size-limit local project writes, use unique temporary files for atomic replacements, and preserve existing manifest/deck metadata.
- Reorder slides with accessible up/down controls and persist the updated deck order.
- Reject undeclared MCP tool arguments, return structured validation results, and add automated project-validator tests.

## 0.3.0
- Added persistent image asset uploads to `project/assets/` and image elements on slides.
- Added undo/redo history and keyboard shortcuts.
- Fixed project JSON import so it works from the project menu regardless of inspector tab.
- Added an MCP stdio server with deck, slide, theme, symbols, and validation tools.
- Added a standalone project validator (`npm run validate`).
- Added MCP setup example and updated implementation/limitation documentation.
