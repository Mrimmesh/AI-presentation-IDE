# Frontend handoff: project revision and conflict API

The backend contract is implemented on `backend/project-revision-store`. The frontend owner should integrate it under `src/**`; backend work must not edit Gemini-owned files.

## Load

`GET /api/project` keeps the current project snapshot shape and adds `_revision`. The response also includes an `ETag` header containing that same SHA-256 revision in quoted form. The revision changes when a manifest, ordered slide JSON file, or local asset file bytes change.

```ts
const response = await fetch('/api/project');
if (!response.ok) throw new Error('Could not load project');
const project = await response.json();
let revision = project._revision;
```

## Save

Send the most recently received revision in `If-Match`. Replace the in-memory revision only after a successful PUT.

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

A stale `If-Match` returns HTTP `409` with `conflict: true`, an explanatory `error`, and `_revision` containing the latest server revision. A successful PUT returns `ok`, `_revision`, `slides`, `preservedDirectories`, and `conflictProtection: true` plus an updated ETag. Requests without `If-Match` remain accepted for backwards compatibility with the current basic editor, but are explicitly unprotected (`conflictProtection: false`).

## External changes

The existing `/api/events` stream emits `data: {"external":true,"file":"...","event":"change|rename"}` when a watched project file changes outside the bridge. The frontend should subscribe and surface a reload/reconcile state when another agent edits the project. Ignore own save events where possible; do not overwrite external edits silently.

## Required UI work

1. Keep the latest revision in non-render state or equivalent.
2. Add `If-Match` to every project PUT.
3. Replace the revision only after a successful PUT.
4. Treat `409` as a conflict; preserve unsaved local edits and do not silently retry.
5. Subscribe to `/api/events` and distinguish external project edits from local saves.
