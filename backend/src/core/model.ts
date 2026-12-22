export type SlideType = 'text' | 'video';
export type SlideDepth = 'core' | 'deep-dive' | 'appendix';
export type SlideStatus = 'never-built' | 'stale' | 'building' | 'ready' | 'failed';

export interface ProjectSettings {
  aspectRatio: '16:9';
  previewVideoQuality: 'low';
  finalVideoQuality: 'high';
}

export interface ProjectManifest {
  version: 1;
  title: string;
  author: string;
  slides: string[];
  settings: ProjectSettings;
}

interface SlideBase {
  id: string;
  title: string;
  type: SlideType;
  notes: string;
  depth: SlideDepth;
  durationSec: number | null;
  video: null;
}

export interface TextSlide extends SlideBase {
  type: 'text';
  source: string;
  override: string | null;
}

export interface VideoSlide extends SlideBase {
  type: 'video';
  scene: string;
  sceneClass: string;
  caption: string;
  verified: boolean;
  verifiedSourceHash: string | null;
}

export type SlideMetadata = TextSlide | VideoSlide;

export interface SlideSummary {
  id: string;
  type: SlideType;
  title: string;
  depth: SlideDepth;
  status: SlideStatus;
  pageCount: number | null;
  verified: boolean | null;
}

export interface ProjectSnapshot {
  manifest: ProjectManifest;
  slides: SlideSummary[];
}

export type JobKind = 'build-slide' | 'build-all' | 'render-video' | 'export-pdf';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export type JobQuality = 'low' | 'high';

export interface Job {
  id: string;
  kind: JobKind;
  slideId: string | null;
  quality: JobQuality | null;
  status: JobStatus;
  progress: number;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode?: string;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info';
export type DiagnosticSource = 'latex' | 'python' | 'manim' | 'toolchain' | 'project';

export interface Diagnostic {
  id: string;
  slideId?: string | null;
  severity: DiagnosticSeverity;
  source: DiagnosticSource;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  raw?: string;
}

export interface TextSlidePatch {
  title?: string;
  notes?: string;
  depth?: SlideDepth;
}

export interface VideoSlidePatch extends TextSlidePatch {
  caption?: string;
  sceneClass?: string;
}

export type SlidePatch = TextSlidePatch | VideoSlidePatch;
