import type { components } from './schema';

export type SlideType = components['schemas']['SlideType'];
export type SlideDepth = components['schemas']['SlideDepth'];
export type SlideStatus = components['schemas']['SlideStatus'];
export type SlideSummary = components['schemas']['SlideSummary'];
export type ProjectManifest = Omit<components['schemas']['slideforge.schema'], '$defs'>;
export type Project = Omit<components['schemas']['Project'], 'manifest'> & { manifest: ProjectManifest };
export type Health = components['schemas']['Health'];
