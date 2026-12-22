import { randomUUID } from 'node:crypto';
import type {
  Diagnostic,
  DiagnosticSeverity,
  DiagnosticSource,
} from './model.js';

export class DiagnosticStore {
  private readonly projectDiagnostics: Diagnostic[] = [];
  private readonly slideDiagnostics = new Map<string, Diagnostic[]>();

  replaceProject(diagnostics: Diagnostic[]): void {
    this.projectDiagnostics.splice(0, this.projectDiagnostics.length, ...diagnostics);
  }

  replaceSlide(slideId: string, diagnostics: Diagnostic[]): void {
    this.slideDiagnostics.set(slideId, [...diagnostics]);
  }

  clearSlide(slideId: string): void {
    this.slideDiagnostics.delete(slideId);
  }

  list(slideId?: string): Diagnostic[] {
    const diagnostics = slideId === undefined
      ? [...this.projectDiagnostics, ...[...this.slideDiagnostics.values()].flat()]
      : [...this.projectDiagnostics, ...(this.slideDiagnostics.get(slideId) ?? [])];
    return diagnostics.map((diagnostic) => ({ ...diagnostic }));
  }
}

export function createDiagnostic(
  severity: DiagnosticSeverity,
  source: DiagnosticSource,
  message: string,
  options: Omit<Diagnostic, 'id' | 'severity' | 'source' | 'message'> = {},
): Diagnostic {
  return {
    id: randomUUID(),
    severity,
    source,
    message,
    ...options,
  };
}
