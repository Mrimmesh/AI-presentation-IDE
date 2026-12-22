export type EventName =
  | 'job.created'
  | 'job.updated'
  | 'job.log'
  | 'slide.status'
  | 'diagnostics.updated'
  | 'file.changed'
  | 'project.reloaded';

export interface ServerEvent {
  event: EventName;
  data: unknown;
}

type Listener = (event: ServerEvent) => void;

export class EventHub {
  private readonly listeners = new Set<Listener>();

  emit(event: EventName, data: unknown): void {
    const message = { event, data };
    for (const listener of this.listeners) listener(message);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }
}
