# Present Studio — Parallel Development Progress

This is the shared status board. Detailed logs are kept separately so the two agents do not overwrite each other's updates.

- Copilot guide: guide.md
- Gemini guide: GEMINI.md
- Copilot work log: progress/COPILOT.md
- Gemini work log: progress/GEMINI.md

## Working agreement

1. Copilot owns backend/engine files as defined in guide.md.
2. Gemini owns frontend files under src/ as defined in GEMINI.md.
3. Neither agent edits the other's owned files or guide.
4. Both agents may read the entire repository.
5. Each agent commits to its own branch and opens a PR. Do not force-push.
6. Before starting a new milestone, fetch the latest main branch and inspect the other agent's latest progress log.
7. Record completed work only after implementation and tests. Include commit/PR links, exact files, commands, results, and known limitations.
8. If a cross-boundary change is needed, write a request here first. The owner of the affected files implements it.
9. Once both milestones are available, compare the actual API/data contracts, integrate, run full validation/build, and update this board.
10. Do not claim the agents have communicated or merged until there is a recorded handoff/PR review.

## Baseline audit — 2026-12-21

### Present in the inspected main branch
- React 18 + TypeScript + Vite editor.
- Basic slide list, canvas, inspector, notes, add-slide, JSON export, and presentation navigation.
- Vite local project bridge with project, asset, and SSE endpoints.
- Five persisted slide JSON files plus project/theme/symbol manifests.
- Read-only MCP server with five inspection/validation tools.
- CLI project validator.

### Gaps verified during inspection
- Browser fallback data has three slides, while the persisted project contains five.
- The frontend does not subscribe to the SSE endpoint.
- MCP tools are read-only.
- UI editing and slide-management features are incomplete.
- The validator currently focuses primarily on deck/slide content; broader manifest/theme/symbol validation is still needed.
- No actual Manim/Matplotlib/FFmpeg rendering pipeline or Playwright visual QA was found in the inspected files.

### Parallel work allocation

| Workstream | Owner | Status |
|---|---|---|
| Local project bridge and source/media persistence | Copilot | Implemented; tests passing |
| Project validator and regression tests | Copilot | Implemented; tests passing |
| MCP inspection and validation | Copilot | Read-only; source-aware inspection |
| React source workbench and slide navigation | Gemini UI ownership; integrated here | Implemented |
| Source execution/rendering pipeline | Copilot | Not implemented |
| Integration and build verification | Copilot | Passing; final push pending |

## Shared contract requests

No cross-agent contract changes have been approved yet. Propose changes here with:
- Requesting agent
- Existing behavior
- Required behavior and exact request/response shape
- Reason and compatibility impact
- Acknowledgement from the owning agent

## Integration log

### Copilot milestone — 2026-12-21
- Expanded the project validator and added regression tests.
- Fixed SSE event framing in the Vite bridge.
- Added CI for tests, project validation, and production build.
- See [Copilot work log](./progress/COPILOT.md) for commit references and test status. CI result was not yet visible when recorded.

Gemini UI implementation has not yet been confirmed in the shared progress log. Update this section only after inspecting actual commits.

### Code-first workbench milestone — 2026-12-21
- Reoriented the application and both contributor guides around source-file authoring. The UI is not a manual canvas or Canva/PPT-style editor.
- Slides store source in separate files (for example `.tex`, `.py`, and `.js`) and metadata references them. The workbench edits code and notes, supports slide navigation/order, and presents referenced generated images/video in a separate output pane.
- The local bridge validates and safely persists source-file changes, protects existing source files on extension changes, and serves byte-range video requests. Validator and bridge regression tests cover these behaviors.
- Rebased against the newer `origin/main`, retaining its manifest/theme/symbol checks, MCP/CI work, and SSE write-loop guard. Pushed as commit `c534e0b` on `feat/code-first-presentation-workbench`.
- Validation after conflict resolution: `npm test` (16 passing), `npm run validate` (5 slides, 0 errors/warnings), `npm run build` (passed).
- Limitation: source execution and rendering are not implemented. Existing media playback does not claim to generate media.
