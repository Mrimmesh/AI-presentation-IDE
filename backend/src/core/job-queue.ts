import { randomUUID } from 'node:crypto';
import type {
  Job,
  JobKind,
  JobQuality,
  JobStatus,
} from './model.js';
import { ProjectError } from './errors.js';

export type JobLane = 'latex' | 'manim' | 'exclusive';
export type JobLogStream = 'stdout' | 'stderr';
export type JobEventName = 'job.created' | 'job.updated' | 'job.log';

export interface JobExecutionContext {
  signal: AbortSignal;
  setProgress(progress: number): void;
  log(stream: JobLogStream, line: string): void;
}

export interface JobTask {
  kind: JobKind;
  slideId: string | null;
  quality: JobQuality | null;
  lane: JobLane;
  scopeId?: string;
  run(context: JobExecutionContext): Promise<void>;
}

interface QueuedTask {
  job: Job;
  lane: JobLane;
  scopeId: string | null;
  run(context: JobExecutionContext): Promise<void>;
  controller: AbortController;
}

type EventPublisher = (event: JobEventName, data: unknown) => void;

const DEFAULT_LIMITS = { latex: 2, manim: 1 } as const;

export class JobQueue {
  private readonly jobs = new Map<string, Job>();
  private readonly logs = new Map<string, Array<{ stream: JobLogStream; line: string }>>();
  private readonly pending: QueuedTask[] = [];
  private readonly active = new Map<string, QueuedTask>();
  private readonly completion = new Map<string, Promise<void>>();
  private readonly limits: typeof DEFAULT_LIMITS;
  private closed = false;

  constructor(
    private readonly publish: EventPublisher,
    limits: typeof DEFAULT_LIMITS = DEFAULT_LIMITS,
  ) {
    this.limits = limits;
  }

  enqueue(task: JobTask): Job {
    if (this.closed) throw new Error('Job queue is shutting down.');
    const job: Job = {
      id: randomUUID(),
      kind: task.kind,
      slideId: task.slideId,
      quality: task.quality,
      status: 'queued',
      progress: 0,
      startedAt: null,
      finishedAt: null,
    };
    const queued: QueuedTask = {
      job,
      lane: task.lane,
      scopeId: task.scopeId ?? null,
      run: task.run,
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.logs.set(job.id, []);
    this.pending.push(queued);
    this.publish('job.created', { job: { ...job } });
    this.pump();
    return { ...job };
  }

  get(id: string): Job | undefined {
    const job = this.jobs.get(id);
    return job ? { ...job } : undefined;
  }

  list(): Job[] {
    return [...this.jobs.values()].reverse().map((job) => ({ ...job }));
  }

  logsFor(id: string, limit = 50): Array<{ stream: JobLogStream; line: string }> {
    return [...(this.logs.get(id) ?? [])].slice(-Math.max(0, limit));
  }

  cancel(id: string): Job | undefined {
    const queuedIndex = this.pending.findIndex((task) => task.job.id === id);
    if (queuedIndex !== -1) {
      const [task] = this.pending.splice(queuedIndex, 1);
      if (task) {
        task.job.status = 'cancelled';
        task.job.finishedAt = new Date().toISOString();
        this.publishUpdated(task.job);
        return { ...task.job };
      }
    }

    const active = this.active.get(id);
    if (active) {
      active.controller.abort();
      this.publishUpdated(active.job);
    }
    const job = this.jobs.get(id);
    return job ? { ...job } : undefined;
  }

  async cancelSlideJobs(slideId: string, scopeId?: string): Promise<void> {
    const tasks = [...this.pending, ...this.active.values()].filter((task) =>
      (task.job.slideId === slideId || task.job.kind === 'build-all') &&
      (scopeId === undefined || task.scopeId === scopeId),
    );
    for (const task of tasks) this.cancel(task.job.id);
    const running = tasks
      .map((task) => this.completion.get(task.job.id))
      .filter((completion): completion is Promise<void> => completion !== undefined);
    await Promise.all(running);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const task of this.pending.splice(0)) {
      task.job.status = 'cancelled';
      task.job.finishedAt = new Date().toISOString();
      this.publishUpdated(task.job);
    }
    for (const task of this.active.values()) task.controller.abort();
    await Promise.all(this.completion.values());
  }

  private pump(): void {
    if (this.closed) return;
    while (true) {
      const exclusiveIndex = this.pending.findIndex((task) => task.lane === 'exclusive');
      const index = this.pending.findIndex((task, pendingIndex) =>
        (exclusiveIndex === -1 || pendingIndex <= exclusiveIndex) &&
        this.canStart(task.lane),
      );
      if (index === -1) return;
      const [task] = this.pending.splice(index, 1);
      if (!task) return;
      task.job.status = 'running';
      task.job.startedAt = new Date().toISOString();
      this.active.set(task.job.id, task);
      this.publishUpdated(task.job);
      const completion = this.execute(task).finally(() => {
        this.active.delete(task.job.id);
        this.completion.delete(task.job.id);
        this.pump();
      });
      this.completion.set(task.job.id, completion);
    }
  }

  private canStart(lane: JobLane): boolean {
    const activeTasks = [...this.active.values()];
    if (lane === 'exclusive') return activeTasks.length === 0;
    if (activeTasks.some((task) => task.lane === 'exclusive')) return false;
    const activeOnLane = activeTasks.filter((task) => task.lane === lane).length;
    return activeOnLane < this.limits[lane];
  }

  private async execute(task: QueuedTask): Promise<void> {
    const context: JobExecutionContext = {
      signal: task.controller.signal,
      setProgress: (progress) => {
        if (!Number.isFinite(progress) || progress < 0 || progress > 1) {
          throw new RangeError('Job progress must be between zero and one.');
        }
        task.job.progress = progress;
        this.publishUpdated(task.job);
      },
      log: (stream, line) => {
        const entries = this.logs.get(task.job.id);
        entries?.push({ stream, line });
        if (entries && entries.length > 1_000) entries.splice(0, entries.length - 1_000);
        this.publish('job.log', { jobId: task.job.id, stream, line });
      },
    };

    let status: JobStatus = 'succeeded';
    try {
      await task.run(context);
      if (task.controller.signal.aborted) status = 'cancelled';
    } catch (error) {
      if (task.controller.signal.aborted) {
        status = 'cancelled';
      } else {
        status = 'failed';
        task.job.errorCode = error instanceof ProjectError ? error.code : 'JOB_FAILED';
        const message = error instanceof Error ? error.message : 'Job failed.';
        context.log('stderr', message);
      }
    }

    task.job.status = status;
    task.job.finishedAt = new Date().toISOString();
    if (status === 'succeeded') task.job.progress = 1;
    this.publishUpdated(task.job);
  }

  private publishUpdated(job: Job): void {
    this.publish('job.updated', { job: { ...job } });
  }
}
