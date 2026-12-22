import type { Health, Project } from './types';
import { demoProject } from './mock-data';

export interface ApiClient {
  readonly mode: 'http' | 'mock';
  getProject(): Promise<Project>;
  openProject(path: string): Promise<Project>;
  createProject(path: string, title: string): Promise<Project>;
  getHealth(): Promise<Health>;
}

export class HttpApiClient implements ApiClient {
  readonly mode = 'http' as const;
  constructor(private readonly baseUrl = import.meta.env.VITE_API_BASE_URL ?? '') {}

  getProject(): Promise<Project> {
    return this.request<Project>('/api/project');
  }

  openProject(path: string): Promise<Project> {
    return this.request<Project>('/api/project/open', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  createProject(path: string, title: string): Promise<Project> {
    return this.request<Project>('/api/project/create', {
      method: 'POST',
      body: JSON.stringify({ path, title }),
    });
  }

  getHealth(): Promise<Health> {
    return this.request<Health>('/api/health');
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
      });
    } catch {
      throw new Error('The SlideForge backend could not be reached. Check that it is running, then retry.');
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      throw new Error(payload?.error?.message ?? `Backend request failed (${response.status}).`);
    }
    return response.json() as Promise<T>;
  }
}

export class MockApiClient implements ApiClient {
  readonly mode = 'mock' as const;

  async getProject(): Promise<Project> {
    return structuredClone(demoProject);
  }

  async openProject(_path: string): Promise<Project> {
    return structuredClone(demoProject);
  }

  async createProject(_path: string, title: string): Promise<Project> {
    return {
      manifest: { ...structuredClone(demoProject.manifest), title, author: '', slides: [] },
      slides: [],
    };
  }

  async getHealth(): Promise<Health> {
    return {
      builderMode: 'mock',
      builderModeReason: 'Mock mode is enabled. Builds are simulated.',
      tools: {
        latex: { found: false, version: null, path: null },
        python: { found: false, version: null, path: null },
        manim: { found: false, version: null, path: null },
        ffmpeg: { found: false, version: null, path: null },
      },
    };
  }
}

export const apiClient: ApiClient =
  import.meta.env.VITE_API_MODE === 'mock' ? new MockApiClient() : new HttpApiClient();
