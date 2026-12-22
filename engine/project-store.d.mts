export interface ProjectElement {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  [key: string]: unknown;
}

export interface ProjectSlide {
  id: string;
  title: string;
  elements: ProjectElement[];
  [key: string]: unknown;
}

export interface ProjectSnapshot {
  name: string;
  theme: Record<string, unknown>;
  slides: ProjectSlide[];
  _revision: string;
}

export function ensureProject(rootInput: string): string;
export function readProjectSnapshot(rootInput: string): ProjectSnapshot;
export function readAgentProject(rootInput: string): {
  manifest: Record<string, unknown>;
  deck: Record<string, unknown>;
  theme: Record<string, unknown>;
  symbols: Record<string, unknown>;
  slides: ProjectSlide[];
};
export function writeProjectSnapshot(
  rootInput: string,
  data: ProjectSnapshot,
  options?: { expectedRevision?: string }
): { revision: string; slideCount: number; preservedDirectories: number };
