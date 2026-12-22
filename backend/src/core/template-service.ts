import { ProjectError } from './errors.js';
import type { TextSlide } from './model.js';
import { validateSlideId, validateSlideFilename } from './path-safety.js';

export class TemplateService {
  createTextWrapper(slide: TextSlide): string {
    const id = validateSlideId(slide.id);
    const source = validateSlideFilename(slide.source);
    const override = slide.override === null ? null : validateSlideFilename(slide.override);
    if (slide.type !== 'text') {
      throw new ProjectError('INVALID_SLIDE', 'Only text slides have a Beamer wrapper.');
    }

    const slideDirectory = `slides/${id}`;
    const lines = [
      '\\documentclass[aspectratio=169]{beamer}',
      '\\input{template/preamble.tex}',
    ];
    if (override !== null) lines.push(`\\input{${slideDirectory}/${override}}`);
    lines.push(
      `\\graphicspath{{${slideDirectory}/build/figures/}}`,
      '\\begin{document}',
      `\\input{${slideDirectory}/${source}}`,
      '\\end{document}',
      '',
    );
    return lines.join('\n');
  }
}
