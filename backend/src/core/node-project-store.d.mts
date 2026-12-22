import type { ProjectStore } from './project-store.js';

export class NodeProjectStore implements ProjectStore {
  private constructor();

  static open(
    rootDirectory: string,
    options?: {
      createIfMissing?: boolean;
      beforeAtomicRename?: (temporaryPath: string, targetPath: string) => Promise<void>;
    },
  ): Promise<NodeProjectStore>;

  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  writeTextAtomic(path: string, contents: string): Promise<void>;
  writeBinaryAtomic(path: string, contents: Uint8Array): Promise<void>;
  exists(path: string): Promise<boolean>;
  listFiles(directory?: string): Promise<string[]>;
  removeFile(path: string): Promise<void>;
  removeEmptyDirectory(directory: string): Promise<void>;
  removeDirectory(directory: string): Promise<void>;
}
