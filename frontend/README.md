# SlideForge frontend

This package is an independent React 18 + strict TypeScript + Vite workspace
slice for F0/F1. It is intentionally limited to source-first project navigation
and read-only output placeholders; it does not provide a canvas or WYSIWYG
placement editor.

## Local development

```sh
npm install
VITE_API_MODE=mock npm run dev
npm run build
npm test
npm run test:e2e
```

Set `VITE_API_MODE=live` (the default) to use the backend contract. Vite proxies
`/api` to `http://127.0.0.1:4317`; change this with
`VITE_API_PROXY_TARGET`. For a deployed frontend, set `VITE_API_BASE_URL` to the
backend origin or serve the frontend behind an `/api` reverse proxy. The welcome
screen can open a project path, the demo fixture, or create a project. Recent
project paths and theme preference are UI preferences; source and project
content are never written to browser storage.

Generate TypeScript contract declarations with `npm run types:generate`.
