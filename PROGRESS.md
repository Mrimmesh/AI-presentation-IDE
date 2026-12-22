# Present Studio — Team Progress

Read [TEAM.md](./TEAM.md) for the collaboration protocol.
- Frontend owner: [Thapathali](./THAPATHALI.md) · [frontend log](./progress/THAPATHALI.md) · [Issue #2](https://github.com/Mrimmesh/AI-presentation-IDE/issues/2)
- Backend/integration owner: [Mrimmesh](./MRIMESH.md) · [backend log](./progress/MRIMESH.md) · [Issue #3](https://github.com/Mrimmesh/AI-presentation-IDE/issues/3)

## Ownership

| Area | Owner | Rule |
|---|---|---|
| React app, editor UI, slide/element interactions, rendering in the browser, SSE client, conflict UX, responsive/accessibility, UI tests | **Thapathali** | Owns `src/**` and frontend tests |
| Vite bridge, filesystem storage, project/API contracts, MCP, validator, media/visual-QA engine, backend tests, CI/build configuration | **Mrimmesh** | Owns `vite.config.ts`, `engine/**`, project schemas/contracts and backend tests |
| Shared contracts/dependencies | Both | Agree in a GitHub issue first; owner applies the change |

All frontend/editor/SSE/conflict/responsive/accessibility/UI-testing work is assigned to Thapathali.

## Current status — 2026-12-21

### Backend milestone
- Revision-safe project storage, stable slide-directory preservation, ETag/If-Match conflict protection, shared Vite/MCP project loading, asset hardening, and engine regression tests are implemented on `backend/project-revision-store`.
- [PR #1 — revision-safe local project persistence and team handoff](https://github.com/Mrimmesh/AI-presentation-IDE/pull/1) is **open, draft, and unmerged**.
- Latest GitHub Actions run #13 passed: 14/14 engine tests, project validation (five slides, zero errors/warnings), and production build.
- The contract in [engine/API-CONTRACT.md](./engine/API-CONTRACT.md) is on that PR branch; it is not yet part of `main`.

### Frontend milestone
- [Issue #2](https://github.com/Mrimmesh/AI-presentation-IDE/issues/2) is the first Thapathali task.
- No frontend implementation has been reported in the repository yet.
- First tasks: audit the current UI, fix persisted-project/fallback consistency, finish slide and element interactions, then integrate revision/conflict/SSE behavior after the backend contract is merged.

### Backend follow-up
- [Issue #3](https://github.com/Mrimmesh/AI-presentation-IDE/issues/3) is assigned to Mrimmesh for backend API integration tests, watcher/asset tests, dependency audit, and renderer/visual-QA planning.

## Build sequence

1. **Baseline and backend handoff:** review PR #1 and read the API contract; keep it unmerged until reviewed.
2. **Editor completion — Thapathali:** real project loading, slide reorder/duplicate/delete, element editing, intentional cards/diagram rendering, undo/redo, and usable save states.
3. **Engine completion — Mrimmesh:** API integration/concurrency tests, watcher/asset reliability, MCP hardening, and a tested first rendering/visual-QA capability.
4. **Integration — both:** validate two-writer conflict handling, external file edits, reload persistence, responsive UI, accessibility, and full CI.
5. **Release — both:** update docs, record limitations, review green PRs, then merge.

## Communication

Use GitHub Issues for tasks, questions, decisions, and blockers; use PR comments for code handoffs and reviews; use `progress/THAPATHALI.md` and `progress/MRIMESH.md` for status. Follow the message format in [TEAM.md](./TEAM.md). Do not treat silence as approval.

## Verification baseline

```bash
npm install
node --test engine/*.test.mjs
npm run validate
npm run build
npm run dev
```

Run relevant checks for every change and record actual results. The UI currently has no recorded frontend test suite; coordinate before changing shared package dependencies.
