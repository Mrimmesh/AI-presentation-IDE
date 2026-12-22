export interface ProjectStore {
  /**
   * Paths are project-root-relative POSIX paths. Implementations must also
   * reject symlinks that resolve outside the project root.
   */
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
