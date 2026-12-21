# Present Studio — Team Development Protocol

**Repository:** [Mrimmesh/AI-presentation-IDE](https://github.com/Mrimmesh/AI-presentation-IDE)

Present Studio is an AI-native presentation development environment. It is not just a prompt box that generates slides. External coding agents use their own native file tools; this application provides the project model, live preview, editing, validation, rendering, and presentation workflow.

## The two owners

| Owner | Primary responsibility | Exclusive code area |
|---|---|---|
| **Thapathali** | Frontend product, editor, interactions, visual quality | `src/**`, frontend/UI tests |
| **Mrimmesh** | Backend, project storage, APIs, MCP, rendering/QA foundations, integration | `vite.config.ts`, `engine/**`, project schemas/contracts, backend tests |

Read the matching role guide before coding: [THAPATHALI.md](./THAPATHALI.md) or [MRIMESH.md](./MRIMESH.md). These are human/coding-agent instructions; they do not start agents automatically.

## Ownership rules

1. The owner of a file makes the change. Thapathali does not edit backend files; Mrimmesh does not edit `src/**`.
2. Thapathali owns **all former Gemini responsibilities**: React UI, slide management, element editing/rendering, SSE subscription, save/conflict UX, responsive behavior, accessibility, and frontend tests.
3. Mrimmesh owns backend APIs, project format, filesystem safety, MCP, validation, engine tests, rendering/QA infrastructure, and integration coordination.
4. Shared files (`package.json`, lockfiles, TypeScript/build configuration, CI, and project/API contracts) require a short agreement in a GitHub issue before they change. Mrimmesh applies an agreed backend/build change; Thapathali records the frontend dependency.
5. Neither owner force-pushes, commits directly to `main`, or silently rewrites the other owner's work.
6. Never claim a feature is finished until its behavior, tests, and limitations are recorded.

## How to communicate

Use GitHub as the team's durable communication channel:

- **GitHub Issues**: requests, bugs, decisions, blockers, cross-owner API changes. Open one issue per coherent task and assign it to the responsible collaborator.
- **Pull request discussion**: code handoffs, review questions, requested changes, test evidence, and approval. Keep implementation discussion attached to the relevant PR.
- **Mentions**: use `@Mrimmesh` for Mrimmesh. Replace `@THAPATHALI_GITHUB_USERNAME` in issue/PR mentions with Thapathali's actual GitHub login once confirmed.
- **Progress files**: update `PROGRESS.md` and the matching file in `progress/` after each milestone. They are status records, not a substitute for asking a question in an issue or PR.

Do not rely on private chat for technical decisions. If a decision affects the codebase, record it in an issue or PR so both collaborators and future coding agents can find it.

### Message format

Use this compact format in an issue or PR comment:

```text
OWNER: @username
REQUEST: What needs to be built or decided?
CONTEXT: Current behavior and relevant files/API.
ACCEPTANCE: Observable behavior that proves it is done.
DEPENDENCIES: Other owner, contract, or PR needed.
TESTS: Commands or scenarios that must pass.
```

For a handoff, the sender posts the PR link, changed files, tests/results, and known limitations. The receiver replies with **accepted**, **changes requested**, or a specific blocker. Silence is not approval.

## Branch and pull-request workflow

- Start from the latest `main` after checking open PRs and `PROGRESS.md`.
- Thapathali branch names: `thapathali/<short-task-name>`.
- Mrimmesh branch names: `mrimmesh/<short-task-name>`.
- One branch per coherent milestone. Keep PRs focused and small enough to review.
- Open a PR into `main`, link its issue, request the other owner's review, and wait for CI.
- Do not merge a PR that changes the other owner's exclusive files without that owner's explicit approval.
- After merging, update the progress board and rebase the next task on the new `main`.

## Build plan

### Phase 0 — Establish the shared baseline
Both owners install dependencies and verify the existing app. Mrimmesh reviews and completes the revision-safe backend PR #1; Thapathali reads the actual UI and the backend API contract. PR #1 is currently a **draft and unmerged**. Its contract is documented on the [backend branch](https://github.com/Mrimmesh/AI-presentation-IDE/tree/backend/project-revision-store); do not assume it is already on `main`.

### Phase 1 — Finish the editor (Thapathali)
Make the persisted project the source of truth; resolve the three-slide fallback versus five-slide project mismatch; build slide reorder/duplicate/delete, element add/delete/edit, functional cards and diagrams, undo/redo, and clear save states. Then connect the editor to revision-aware saves and external-change events when the backend contract is merged.

### Phase 2 — Strengthen the engine (Mrimmesh)
Keep filesystem persistence, stable slide identities, project validation, asset handling, and MCP reliable. Add integration tests for the project API and concurrent saves. Define and implement rendering/visual-QA capabilities incrementally; do not advertise Manim, FFmpeg, Python, or 3D support until they exist and are tested.

### Phase 3 — Integrate and harden (both)
Test the real editor against the real project folder. Verify reload persistence, two-writer conflict handling, external agent edits, missing assets, presentation playback, responsive layouts, keyboard access, and the complete CI pipeline.

### Phase 4 — Release
Update README and setup instructions, record known limitations, confirm a clean production build, and merge only reviewed, green PRs.

## Standard verification

From the repository root:

```bash
npm install
node --test engine/*.test.mjs
npm run validate
npm run build
npm run dev
```

Run the available commands relevant to your change. UI-specific test commands should be added to the README when a frontend test runner is introduced. Report skipped commands explicitly.

## Collaborator access

Repository owner: open **Settings → Collaborators** (or **Collaborators and teams**) and invite each person's exact GitHub username with the required write access. Do not guess a GitHub login from a person's display name. Thapathali's GitHub username still needs to be supplied before their invitation and `@mention` can be completed.
