# Frontend handoff: project revision and conflict API

This backend contract is implemented on `backend/project-revision-store` and included in [PR #1](https://github.com/Mrimmesh/AI-presentation-IDE/pull/1). It is not on `main` until that PR is reviewed and merged. Thapathali owns the client integration under `src/**`; Mrimmesh owns the backend implementation.

## Load

`GET /api/project` keeps the current editor snapshot shape and adds `_revision`. The response also includes an `ETag` header with the same SHA-256 revision in quoted form. The revision changes when a manifest, ordered slide JSON file, or local asset bytes change.

```ts
const response = await fetch('/api/project');
if (!response.ok) throw new Error('Could not load project');
const project = await response.json();
let revision = project._revision;
```

## Save

Send the latest revision in `If-Match`. Replace the in-memory revision only after a successful PUT.

```ts
const response = await fetch('/api/project', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'If-Match': `"${revision}"`
  },
  body: JSON.stringify(project)
});

if (response.status === 409) {
  const conflict = await response.json();
  // Keep local edits. Show a conflict state and offer reload/reconcile.
  // Do not retry this snapshot automatically.
} else if (!response.ok) {
  throw new Error('Project save failed');
} else {
  const saved = await response.json();
  revision = saved._revision;
}
```

A stale `If-Match` returns HTTP `409` with `conflict: true`, an explanatory `error`, and `_revision` containing the latest server revision. A successful PUT returns `ok`, `_revision`, slide count, preserved directory count, and `conflictProtection: true`, with an updated ETag. Requests without `If-Match` remain accepted temporarily for compatibility with the current basic editor, but are explicitly unprotected (`conflictProtection: false`).

## External changes

The `/api/events` stream emits `data: {"external":true,"file":"...","event":"change|rename"}` when a watched project file changes outside the bridge. Thapathali's frontend should subscribe with `EventSource` and surface a reload/reconcile state when an external file changes. Preserve unsaved local edits; never silently overwrite them or create a save/reload loop.

## Required frontend work

1. Keep the latest revision in non-render state or equivalent.
2. Add `If-Match` to every project PUT.
3. Replace the revision only after a successful PUT.
4. Treat `409` as a conflict; preserve local edits and do not silently retry.
5. Subscribe to `/api/events` and distinguish external file changes from the editor's own saves.
6. Add UI-level tests for successful saves, stale saves, and external-change notifications once the frontend test harness is available.

Coordinate implementation and integration with Mrimmesh through a GitHub issue/PR. Do not edit backend files to work around contract gaps.
