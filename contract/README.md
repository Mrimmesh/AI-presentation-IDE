# SlideForge API and project contract

This directory is the source of truth for the REST/SSE API and on-disk project
formats. Backend and frontend implementations must follow these schemas; when
they change, update this contract first and add an entry to `CHANGELOG.md`.

## Files

- `openapi.yaml` — OpenAPI 3.1 description for REST, SSE, and generated artifacts.
- `schemas/slideforge.schema.json` — version 1 project manifest schema.
- `schemas/slide.schema.json` — shared text/video slide metadata schema.
- `examples/` — representative request payloads, errors, project data, and job state.

## Project and path safety

Project files are the source of truth. The manifest's `slides` array defines
display order, while each slide directory contains `slide.json` and source files.
All API file paths are relative to the currently opened project. The backend
must reject traversal, absolute paths, and symlinks that resolve outside the
project root. Generated files live under each slide's `build/` directory and
must not replace authoring sources.

Text slides compile a Beamer wrapper around `template/preamble.tex`, optional
`override.tex`, and the `slide.tex` frame body. Overlays can produce multiple
PDF pages. Figures are separate source files in `figures/` and their generated
images are written under `build/figures/`. Video slides have a Manim scene and
produce low/high quality media plus a poster. Video is not embedded in exported
PDFs except as an optional placeholder page.

## API conventions

- The backend listens on port `4317` by default; clients must permit a
  configurable API base URL for local wrapper use.
- Successful build/render/export creation returns HTTP `202` with a job.
- File writes are UTF-8 and atomic.
- Errors use `{ "error": { "code": "...", "message": "...", "details": {} } }`.
- Job and file-change updates are published as named events over
  `GET /api/events`.
- Mock builder output must be clearly disclosed by health/toolchain information
  and visible mock watermarks; mock output is never represented as a real render.

SSE event names use JSON payloads in the `data` field:

| Event | Payload schema |
|---|---|
| `job.created`, `job.updated` | `JobEventData` |
| `job.log` | `JobLogEventData` |
| `slide.status` | `SlideStatusEventData` |
| `diagnostics.updated` | `DiagnosticsUpdatedEventData` |
| `file.changed` | `FileChangedEventData` |
| `project.reloaded` | `ProjectReloadedEventData` |

## MCP tools

The backend exposes the same project core over MCP stdio. Tool implementations
must use the same path guards, validation, job queue, and diagnostics as REST;
they must not provide arbitrary filesystem access.

- `list_slides`
- `get_slide`
- `duplicate_slide`
- `update_slide`
- `list_files`
- `read_file`
- `write_file`
- `create_slide`
- `reorder_slides`
- `delete_slide`
- `build_slide`
- `build_all`
- `render_video` (quality: `low` or `high`)
- `mark_video_verified`
- `get_diagnostics`
- `get_job`
- `list_jobs`
- `cancel_job`
- `project_health`

## Initial implementation boundary

This is the B0 contract milestone. It specifies behavior but does not claim that
the REST server, builders, job queue, artifact serving, or MCP tools are
implemented. Those arrive in later backend milestones and must be tested before
being described as functional.
