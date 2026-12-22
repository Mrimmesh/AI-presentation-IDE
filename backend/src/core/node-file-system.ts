import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function createTemporaryDirectory(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function writeTemporaryFile(path: string, contents: Uint8Array): Promise<void> {
  await writeFile(path, contents, { flag: 'wx' });
}

export async function readTemporaryFile(path: string): Promise<Buffer> {
  return readFile(path);
}

export async function removeTemporaryDirectory(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}
