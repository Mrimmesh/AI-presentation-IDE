import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Project } from '../api/types';

export type ThemePreference = 'dark' | 'light' | 'system';
type StudioState = {
  project: Project | null;
  activeSlideId: string | null;
  backendError: string | null;
  loading: boolean;
  theme: ThemePreference;
  recentProjects: string[];
  setProject: (project: Project) => void;
  setBackendError: (message: string | null) => void;
  setLoading: (loading: boolean) => void;
  setTheme: (theme: ThemePreference) => void;
  addRecentProject: (path: string) => void;
  selectSlide: (id: string) => void;
};

const initialTheme: ThemePreference =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';

const preferenceStorage = {
  getItem: (key: string): string | null => {
    try { return typeof window === 'undefined' ? null : window.localStorage.getItem(key); }
    catch { return null; }
  },
  setItem: (key: string, value: string): void => {
    try { if (typeof window !== 'undefined') window.localStorage.setItem(key, value); }
    catch { /* Preferences remain in memory when storage is unavailable. */ }
  },
  removeItem: (key: string): void => {
    try { if (typeof window !== 'undefined') window.localStorage.removeItem(key); }
    catch { /* Storage can be disabled by browser policy. */ }
  },
};

export const useStudioStore = create<StudioState>()(
  persist(
    (set) => ({
      project: null,
      activeSlideId: null,
      backendError: null,
      loading: false,
      theme: initialTheme,
      recentProjects: [],
      setProject: (project) => set({ project, activeSlideId: project.slides[0]?.id ?? null, backendError: null }),
      setBackendError: (backendError) => set({ backendError }),
      setLoading: (loading) => set({ loading }),
      setTheme: (theme) => set({ theme }),
      addRecentProject: (path) => set((state) => ({
        recentProjects: [path, ...state.recentProjects.filter((recentPath) => recentPath !== path)].slice(0, 5),
      })),
      selectSlide: (activeSlideId) => set({ activeSlideId }),
    }),
    {
      name: 'slideforge-ui-preferences',
      storage: createJSONStorage(() => preferenceStorage),
      partialize: ({ theme, recentProjects }) => ({ theme, recentProjects }),
    },
  ),
);
