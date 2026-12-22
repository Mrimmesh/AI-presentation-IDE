import { cloneElement, forwardRef, isValidElement, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { X } from 'lucide-react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
};

export function Button({ variant = 'secondary', className = '', ...props }: ButtonProps) {
  return <button className={`button button-${variant} ${className}`} {...props} />;
}

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }
>(function IconButton({ label, children, className = '', ...props }, ref) {
  return <button ref={ref} className={`icon-button ${className}`} aria-label={label} title={label} {...props}>{children}</button>;
});

export function Tabs({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: Array<{ value: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          id={`tab-${tab.value}`}
          className="tab"
          role="tab"
          type="button"
          aria-selected={value === tab.value}
          tabIndex={value === tab.value ? 0 : -1}
          onClick={() => onChange(tab.value)}
          onKeyDown={(event) => {
            const currentIndex = tabs.findIndex((entry) => entry.value === value);
            const nextIndex = event.key === 'ArrowRight'
              ? (currentIndex + 1) % tabs.length
              : event.key === 'ArrowLeft'
                ? (currentIndex - 1 + tabs.length) % tabs.length
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? tabs.length - 1
                    : currentIndex;
            if (nextIndex !== currentIndex) {
              event.preventDefault();
              onChange(tabs[nextIndex].value);
              document.getElementById(`tab-${tabs[nextIndex].value}`)?.focus();
            }
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  const tooltipId = useId();
  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, {
      'aria-describedby': [
        (children.props as { 'aria-describedby'?: string })['aria-describedby'],
        tooltipId,
      ].filter(Boolean).join(' '),
    })
    : children;
  return (
    <span className="tooltip-wrap">
      {trigger}
      <span id={tooltipId} className="tooltip-content" role="tooltip">{label}</span>
    </span>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section ref={panelRef} className="dialog-panel" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <header className="dialog-heading">
          <h2 id="dialog-title">{title}</h2>
          <IconButton ref={closeRef} label="Close dialog" onClick={onClose}><X size={16} /></IconButton>
        </header>
        {children}
      </section>
    </div>
  );
}

export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-wrap">
      <Button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        {label}
      </Button>
      {open && <div role="menu" className="menu-popover" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

export function Toast({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{message}</span>
      {onDismiss && <IconButton label="Dismiss notification" onClick={onDismiss}><X size={14} /></IconButton>}
    </div>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'danger' }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true">SF</span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function SplitPane({
  left,
  right,
  label = 'Resize panes',
  initial = 24,
}: {
  left: ReactNode;
  right: ReactNode;
  label?: string;
  initial?: number;
}) {
  const [ratio, setRatio] = useState(initial);
  const layoutRef = useRef<HTMLDivElement>(null);
  const activePointer = useRef<number | null>(null);
  const updateRatio = (clientX: number) => {
    const bounds = layoutRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0) return;
    setRatio(Math.max(15, Math.min(42, ((clientX - bounds.left) / bounds.width) * 100)));
  };
  const resizeFromPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointer.current = event.pointerId;
    updateRatio(event.clientX);
  };
  const resizeFromKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') setRatio((current) => Math.max(15, current - 2));
    else if (event.key === 'ArrowRight') setRatio((current) => Math.min(42, current + 2));
    else return;
    event.preventDefault();
  };
  return (
    <div className="split-layout" ref={layoutRef} style={{ gridTemplateColumns: `${ratio}fr 6px ${100 - ratio}fr` }}>
      <div className="split-content">{left}</div>
      <div
        className="split-handle"
        role="separator"
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={15}
        aria-valuemax={42}
        aria-valuenow={Math.round(ratio)}
        tabIndex={0}
        onPointerDown={resizeFromPointer}
        onPointerMove={(event) => {
          if (activePointer.current === event.pointerId) updateRatio(event.clientX);
        }}
        onPointerUp={(event) => {
          if (activePointer.current === event.pointerId) activePointer.current = null;
        }}
        onPointerCancel={(event) => {
          if (activePointer.current === event.pointerId) activePointer.current = null;
        }}
        onLostPointerCapture={() => {
          activePointer.current = null;
        }}
        onKeyDown={resizeFromKeyboard}
      />
      <div className="split-content">{right}</div>
    </div>
  );
}
