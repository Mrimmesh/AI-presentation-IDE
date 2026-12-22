# STATE (updated 2026-12-22)

## Audit (M0)
- main = 836dee6 (PR5 backend+MCP, PR6 hardening, PR7 CI merged). Confirmed via gh.
- PR8 (workspace frontend): conflicts with main resolved by merging main into be/p2-workspace-frontend
  (ci.yml rewritten for root workspace; backend-ci.yml folded in as Windows job). Local `npm run check` green.
- PRs 1-3 (old stacked frontend F0-F7) still open; to be reviewed in M1.
- CI: every new run on PR8 and main is `action_required` -> owner must approve in Actions tab. Not bypassable.

## Branches
- be/p2-workspace-frontend (PR8, awaiting CI approval)
- integration (stacked on PR8; all further work lands here until CI can run)

## Next
- M1 review PRs 1-3 -> M3 editor/sidebar/preview/console -> M4 presenter -> M5 real builders -> M6 Manim/export -> M7 polish.

## Blocked
- Merging anything to main: CI approval required.
