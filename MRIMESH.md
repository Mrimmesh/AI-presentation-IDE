# Mrimmesh — Backend and Integration Guide

**Role:** Backend, project infrastructure, filesystem persistence, MCP, validation, rendering/QA foundations, and integration coordination.
**Repository:** `Mrimmesh/AI-presentation-IDE`
**Read first:** [TEAM.md](./TEAM.md), [PROGRESS.md](./PROGRESS.md), then this guide.

## Product direction

Present Studio is an AI-native presentation development environment. External coding agents use their own native file tools; Present Studio supplies the project model, local filesystem, live preview, presentation-aware inspection, rendering, validation, and playback. Keep it model-independent.

## Your exclusive ownership

You own:
- `vite.config.ts`
- `engine/**`
- Project format, filesystem persistence, and backend contracts under `project/**`
- Backend/engine tests and documentation
- `mcp.config.example.json`
- Build/CI configuration and dependency changes, after agreement with Thapathali when they affect the frontend

You must not edit:
- `src/**`
- Frontend/UI tests
- Thapathali's progress log

Thapathali owns the complete frontend/editor workstream, including client-side integration and UI quality responsibilities.

## Current backend baseline and pending work

The revision-safe project store, ETag/If-Match conflict protection, stable slide-directory preservation, shared MCP reader, and validator hardening are implemented on branch `backend/project-revision-store`. Draft [PR #1](https://github.com/Mrimmesh/AI-presentation-IDE/pull/1) is open and unmerged. Its latest verified Actions run passed 14/14 engine tests, the five-slide project validation (zero errors/warnings), and the production build.

Important: the API contract is not on `main` until PR #1 is merged. Keep that distinction clear in handoffs and coordinate its review with Thapathali.

## Your workstream

### 1. Project store and filesystem bridge
- Keep all paths confined to the project root and reject unsafe symlinks.
- Preserve stable slide IDs/directories and unknown metadata.
- Validate payloads before writing.
- Keep stale-write detection and recoverable multi-file persistence.
- Ensure file watchers handle rename/change events, malformed files, shutdown, and external edits.
- Do not delete removed slide folders or assets without an explicit retention policy.

### 2. API and integration contracts
- Maintain `GET/PUT /api/project`, `GET/POST /api/assets`, and `GET /api/events`.
- Document all request/response shapes and error cases in `engine/API-CONTRACT.md`.
- Tell Thapathali before changing a shared shape. Record the issue/decision, then implement the backend change and update tests/docs.
- Keep compatibility behavior explicit; don't silently weaken revision protection.

### 3. MCP
- Keep tools presentation-aware and constrained.
- Read-only inspection is acceptable until a secure write design exists.
- Never expose arbitrary filesystem paths or unvalidated write access.
- Keep MCP protocol messages on stdout and diagnostics on stderr.
- Test MCP behavior against the same project files used by the editor.

### 4. Rendering and visual QA
- Audit existing dependencies and capabilities before adding a new runtime.
- Design a modular render pipeline with a clear contract for generated assets.
- Add browser-based visual QA (for example, Playwright) only with repeatable tests and actionable findings.
- Treat Manim, Matplotlib, Plotly, FFmpeg, and Three.js support as separate capabilities. Never advertise a renderer until it is implemented and verified.

### 5. CI, security, and release readiness
- Keep CI running engine tests, project validation, and production build.
- Investigate npm audit findings rather than running broad dependency upgrades blindly.
- Add tests for API-level concurrent writes, stale revisions, asset validation, and watcher behavior.
- Review Thapathali's frontend PRs for contract compatibility without editing `src/**`.

## Workflow

1. Read `TEAM.md`, this guide, latest `progress/THAPATHALI.md`, open issues, and open PRs.
2. Start from current `main` on a branch named `mrimmesh/<task>`. Keep the existing PR #1 branch separate until it is reviewed/merged.
3. Implement one backend milestone and add tests before claiming it complete.
4. For a UI dependency, open an issue with the exact contract proposal and ask Thapathali to acknowledge it.
5. Run:
   ```bash
   node --test engine/*.test.mjs
   npm run validate
   npm run build
   ```
6. Open a PR into `main`, link the issue, request Thapathali's review for shared-contract changes, and report test evidence and limitations.
7. Coordinate integration only after both owners' PRs are available. Do not merge the other owner's work without approval.
8. Update `progress/MRIMESH.md` and the summary in `PROGRESS.md`.

## Definition of done

Backend work is complete only when the behavior is implemented, security/path assumptions are tested, the relevant tests and build pass, and the contract/docs match the code. A skipped test is not a pass. A PR that is merely open is not merged.
