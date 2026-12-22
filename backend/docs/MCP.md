# SlideForge MCP server

## Start

```sh
# From the repository root, copy the demo before letting the server edit it.
cp -R fixtures/demo-lecture .slideforge-demo-lecture
npm install
npm run build --workspace @slideforge/backend
node backend/.build/cli/main.js mcp /absolute/path/to/.slideforge-demo-lecture
```

PowerShell:

```powershell
Copy-Item -Recurse fixtures/demo-lecture .slideforge-demo-lecture
npm install
npm run build --workspace @slideforge/backend
node backend/.build/cli/main.js mcp "$PWD/.slideforge-demo-lecture"
```

The stdio transport reserves stdout for MCP protocol messages; logs go to stderr.
The project root is fixed at startup, and file tools cannot escape or access
`.git`, `node_modules`, `.slideforge`, `build/`, absolute paths, symlinks,
Windows drives or UNC paths.

Mock builds produce placeholder output; they do not compile or validate LaTeX
or Manim sources. Use a copy of `fixtures/demo-lecture` so MCP edits cannot
change the checked-in demo.

## Client configuration

```json
{
  "mcpServers": {
    "slideforge": {
      "command": "node",
      "args": ["/absolute/path/to/backend/.build/cli/main.js", "mcp", "/absolute/path/to/.slideforge-demo-lecture"],
      "env": {
        "SLIDEFORGE_BUILDER": "mock"
      }
    }
  }
}
```

Windows:

```json
{
  "mcpServers": {
    "slideforge": {
      "command": "node.exe",
      "args": ["C:\\slideforge\\backend\\.build\\cli\\main.js", "mcp", "C:\\slideforge\\.slideforge-demo-lecture"],
      "env": {
        "SLIDEFORGE_BUILDER": "mock"
      }
    }
  }
}
```

## Tool reference

| Tool | Purpose |
|---|---|
| `project_health` | Project name, slide count, builder mode, toolchain availability and server version. |
| `list_slides` | List ordered slide summaries. |
| `get_slide` | Read one slide summary and metadata. |
| `list_files` | Bounded project tree with relative paths, sizes and types. |
| `read_file` | Read UTF-8 text up to 1 MB. |
| `write_file` | Atomic conflict-aware text write with optional expected SHA-256 hash. |
| `create_slide` | Create a text or video slide. |
| `update_slide` | Patch title, notes, depth, caption or scene class. |
| `duplicate_slide` | Duplicate a slide. |
| `reorder_slides` | Replace the complete slide order. |
| `delete_slide` | Delete a slide after `confirm: true`. |
| `mark_video_verified` | Mark a video verified only after a low render exists. |
| `build_slide` | Start or optionally wait for one slide build. |
| `build_all` | Start or optionally wait for all slide builds. |
| `render_video` | Start low/high video rendering; high requires verification. |
| `get_diagnostics` | Get project or slide diagnostics. |
| `get_job` | Get status, progress and last 50 log lines. |
| `list_jobs` | List all jobs. |
| `cancel_job` | Cancel a queued or running job. |

Every tool returns structured content and a short text summary. Failures return
`isError: true`, a stable code and a readable message.

## VS Code

Copy the demo lecture as described above, then save this as
`.vscode/mcp.json` (adjust the server path if the repository is elsewhere):

```json
{
  "servers": {
    "slideforge": {
      "type": "stdio",
      "command": "node",
      "args": [
        "${workspaceFolder}/backend/.build/cli/main.js",
        "mcp",
        "${workspaceFolder}/.slideforge-demo-lecture"
      ],
      "env": {
        "SLIDEFORGE_BUILDER": "mock"
      }
    }
  }
}
```

## Worked workflow

1. Call `create_slide` with `type: "text"` and a title.
2. Call `list_slides` to obtain the generated slide id.
3. Call `read_file` with `path: "slides/<id>/slide.tex"` and save its `hash`.
4. Call `write_file` with `path: "slides/<id>/slide.tex"`, Beamer body
   `content`, and `expectedHash` set to the hash from `read_file`.
5. Call `build_slide` with `slideId`, `force: true`, and `waitSeconds: 60`.
6. If the build failed, call `get_diagnostics` with `slideId`.
7. Re-read the source to get its current hash before another edit, then call
   `write_file` with that hash as `expectedHash` and build again.
