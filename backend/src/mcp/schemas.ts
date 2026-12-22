import { z } from 'zod';

export const emptySchema = z.object({});
export const slideIdSchema = z.object({ slideId: z.string().min(1) });
export const slideCreateSchema = z.object({
  type: z.enum(['text', 'video']),
  title: z.string().min(1),
  afterId: z.string().optional(),
});
export const slideUpdateSchema = z.object({
  slideId: z.string().min(1),
  title: z.string().optional(),
  notes: z.string().optional(),
  depth: z.enum(['core', 'deep-dive', 'appendix']).optional(),
  caption: z.string().optional(),
  sceneClass: z.string().optional(),
});
export const reorderSchema = z.object({ ids: z.array(z.string().min(1)) });
export const deleteSchema = z.object({ slideId: z.string().min(1), confirm: z.boolean() });
export const markVerifiedSchema = z.object({
  slideId: z.string().min(1),
  verified: z.boolean(),
});
export const waitSchema = z.object({ waitSeconds: z.number().int().min(0).max(60).optional() });
export const buildSlideSchema = waitSchema.extend({ slideId: z.string().min(1), force: z.boolean().optional() });
export const buildAllSchema = waitSchema.extend({ force: z.boolean().optional() });
export const renderVideoSchema = waitSchema.extend({
  slideId: z.string().min(1),
  quality: z.enum(['low', 'high']),
});
export const fileReadSchema = z.object({ path: z.string().min(1) });
export const fileWriteSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  expectedHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
export const listFilesSchema = z.object({
  depth: z.number().int().min(1).max(20).optional(),
  limit: z.number().int().min(1).max(10_000).optional(),
});
export const diagnosticsSchema = z.object({ slideId: z.string().optional() });
export const jobIdSchema = z.object({ jobId: z.string().min(1) });
