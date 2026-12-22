import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog, SplitPane, Tabs, Tooltip, Button } from './index';

afterEach(cleanup);

describe('accessible UI primitives', () => {
  it('exposes tabs with selected state', () => {
    render(<Tabs label="Project sections" value="slides" onChange={() => undefined} tabs={[
      { value: 'slides', label: 'Slides' }, { value: 'files', label: 'Files' },
    ]} />);
    expect(screen.getByRole('tab', { name: 'Slides' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('tabindex', '-1');
  });

  it('allows keyboard resizing and announces the separator value', () => {
    render(<SplitPane left="Sidebar" right="Editor" initial={25} />);
    const separator = screen.getByRole('separator', { name: 'Resize panes' });
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(separator).toHaveAttribute('aria-valuenow', '27');
  });

  it('resizes with captured pointer events without global listeners', () => {
    render(<SplitPane left="Sidebar" right="Editor" initial={25} />);
    const separator = screen.getByRole('separator', { name: 'Resize panes' });
    const layout = separator.parentElement;
    if (!layout) throw new Error('Split layout was not rendered.');
    vi.spyOn(layout, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      width: 100,
      right: 100,
      top: 0,
      bottom: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    Object.defineProperty(separator, 'setPointerCapture', { value: vi.fn() });
    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 25 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 35 });
    expect(separator).toHaveAttribute('aria-valuenow', '35');
    fireEvent.pointerUp(separator, { pointerId: 1 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 80 });
    expect(separator).toHaveAttribute('aria-valuenow', '35');
  });

  it('closes a modal dialog with Escape', () => {
    const onClose = vi.fn();
    render(<Dialog open title="Confirm" onClose={onClose}>Dialog contents</Dialog>);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
  });

  it('associates the tooltip description with its trigger', () => {
    render(<Tooltip label="Help text"><Button>Help</Button></Tooltip>);
    const trigger = screen.getByRole('button', { name: 'Help' });
    expect(trigger).toHaveAttribute('aria-describedby');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Help text');
  });
});
