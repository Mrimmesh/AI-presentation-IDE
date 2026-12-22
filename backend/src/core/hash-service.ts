import { normalizeProjectPath } from './path-safety.js';

export async function hashInputs(
  files: Readonly<Record<string, string>>,
): Promise<string> {
  const entries = Object.entries(files).map(([path, contents]) => [
    normalizeProjectPath(path),
    contents,
  ] as const).sort(([left], [right]) => (
    left < right ? -1 : left > right ? 1 : 0
  ));
  const input = JSON.stringify(entries);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
