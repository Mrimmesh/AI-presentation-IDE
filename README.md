# Present Studio 0.3 — local-first presentation IDE

This repository contains the Present Studio presentation IDE, its local filesystem bridge, MCP inspection server, project validator, and a five-slide starter deck.

## Team development

- [TEAM.md](./TEAM.md) — ownership, communication, branch rules, and development plan.
- [THAPATHALI.md](./THAPATHALI.md) — frontend/editor development guide.
- [MRIMESH.md](./MRIMESH.md) — backend/engine and integration guide.
- [PROGRESS.md](./PROGRESS.md) — current milestones and ownership status.

Use GitHub Issues for tasks and cross-owner requests, and pull requests for code review and handoffs. Invite collaborators by their exact GitHub usernames in repository Settings → Collaborators.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173.

## Useful commands

- `npm run validate` — validate the starter deck.
- `node --test engine/*.test.mjs` — run backend/engine regression tests.
- `npm run mcp` — start the read-only MCP server for external coding agents.
- `npm run build` — type-check and build the app.

See `CHANGELOG.md` and `engine/README.md` for engine details. Do not describe a capability as implemented until it is present and verified.
