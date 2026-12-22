import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ToolStatus {
  found: boolean;
  version: string | null;
  path: string | null;
}

export interface ToolchainStatus {
  latex: ToolStatus;
  python: ToolStatus;
  manim: ToolStatus;
  ffmpeg: ToolStatus;
}

export interface BuilderModeSelection {
  mode: 'real' | 'mock';
  reason: string;
}

const TOOL_COMMANDS = {
  latex: ['pdflatex'],
  python: process.platform === 'win32' ? ['python'] : ['python3', 'python'],
  manim: ['manim'],
  ffmpeg: ['ffmpeg'],
} as const;

async function findExecutable(names: readonly string[]): Promise<string | null> {
  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  for (const name of names) {
    try {
      const { stdout } = await execFileAsync(locator, [name], {
        encoding: 'utf8',
        timeout: 2_000,
        windowsHide: true,
      });
      const result = stdout.trim().split(/\r?\n/)[0];
      if (result) return result;
    } catch (error) {
      if (error instanceof Error && 'code' in error) {
        const code = error.code;
        if (code === 1) continue;
      }
      throw error;
    }
  }
  return null;
}

async function inspectTool(
  names: readonly string[],
  versionArgs: readonly string[] = ['--version'],
): Promise<ToolStatus> {
  const executablePath = await findExecutable(names);
  if (!executablePath) return { found: false, version: null, path: null };
  try {
    const { stdout, stderr } = await execFileAsync(executablePath, [...versionArgs], {
      encoding: 'utf8',
      timeout: 3_000,
      windowsHide: true,
    });
    const version = `${stdout}\n${stderr}`.trim().split(/\r?\n/).find(Boolean) ?? null;
    return { found: true, version, path: executablePath };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { found: false, version: null, path: null };
    }
    throw error;
  }
}

export async function detectToolchain(): Promise<ToolchainStatus> {
  const [latex, python, manim, ffmpeg] = await Promise.all([
    inspectTool(TOOL_COMMANDS.latex),
    inspectTool(TOOL_COMMANDS.python),
    inspectTool(TOOL_COMMANDS.manim),
    inspectTool(TOOL_COMMANDS.ffmpeg, ['-version']),
  ]);
  return { latex, python, manim, ffmpeg };
}

export function selectBuilderMode(
  configured: string | undefined,
): BuilderModeSelection {
  if (configured === 'real') {
    return {
      mode: 'real',
      reason: 'Real builder mode was explicitly requested; real builders are not implemented yet.',
    };
  }
  if (configured === 'mock') {
    return { mode: 'mock', reason: 'Mock builder mode was explicitly requested.' };
  }
  if (configured !== undefined && configured !== 'auto') {
    throw new Error('SLIDEFORGE_BUILDER must be auto, real, or mock.');
  }
  return {
    mode: 'mock',
    reason: 'Auto mode uses mock until real builders are implemented.',
  };
}
