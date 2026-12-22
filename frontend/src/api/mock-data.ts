import type { Project } from './types';

export const mockAssets = {
  previewPdf: '/mock-assets/placeholder.pdf',
  video: '/mock-assets/placeholder.mp4',
  poster: '/mock-assets/poster.svg',
};

export const demoProject: Project = {
  manifest: {
    version: 1,
    title: 'Electromagnetic Induction',
    author: 'SlideForge Demo',
    slides: [
      '001-title',
      '002-magnetic-flux',
      '003-faradays-law',
      '004-coil-demo',
      '005-lenzs-law',
      '006-summary',
    ],
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
    },
  },
  slides: [
    { id: '001-title', type: 'text', title: 'Electromagnetic Induction', depth: 'core', status: 'ready', pageCount: 1, verified: null },
    { id: '002-magnetic-flux', type: 'text', title: 'Magnetic flux', depth: 'core', status: 'ready', pageCount: 1, verified: null },
    { id: '003-faradays-law', type: 'text', title: "Faraday's law", depth: 'core', status: 'never-built', pageCount: null, verified: null },
    { id: '004-coil-demo', type: 'video', title: 'Coil demonstration', depth: 'deep-dive', status: 'stale', pageCount: null, verified: false },
    { id: '005-lenzs-law', type: 'text', title: "Lenz's law", depth: 'core', status: 'never-built', pageCount: null, verified: null },
    { id: '006-summary', type: 'text', title: 'Key takeaways', depth: 'appendix', status: 'never-built', pageCount: null, verified: null },
  ],
};
