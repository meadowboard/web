import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { insetStyle, placeBeside } from './anchored.ts';

function box(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
}

function setup(trigger: DOMRect, popup: DOMRect, dir: 'ltr' | 'rtl' = 'ltr') {
  const triggerEl = document.createElement('button');
  const popupEl = document.createElement('div');
  triggerEl.style.direction = dir;
  document.body.append(triggerEl, popupEl);
  vi.spyOn(triggerEl, 'getBoundingClientRect').mockReturnValue(trigger);
  vi.spyOn(popupEl, 'getBoundingClientRect').mockReturnValue(popup);
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
  return { triggerEl, popupEl };
}

describe('placeBeside', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('puts the popup just below the trigger, lined up with its start edge', () => {
    const { triggerEl, popupEl } = setup(box(100, 50, 80, 30), box(0, 0, 200, 150));
    expect(placeBeside(triggerEl, popupEl, 'start')).toEqual({
      flip: { block: false, inline: false },
      at: { block: 84, inline: 100 },
    });
  });

  it('lines the popup up with the end edge when asked', () => {
    const { triggerEl, popupEl } = setup(box(500, 50, 80, 30), box(0, 0, 200, 150));
    expect(placeBeside(triggerEl, popupEl, 'end').at).toEqual({ block: 84, inline: 380 });
  });

  it('opens above when there is no room below and more room above', () => {
    const { triggerEl, popupEl } = setup(box(100, 700, 80, 30), box(0, 0, 200, 150));
    const { flip, at } = placeBeside(triggerEl, popupEl, 'start');
    expect(flip.block).toBe(true);
    expect(at.block).toBe(546);
  });

  it('opens from the other edge when the requested one would leave the window', () => {
    const { triggerEl, popupEl } = setup(box(900, 50, 80, 30), box(0, 0, 200, 150));
    const { flip, at } = placeBeside(triggerEl, popupEl, 'start');
    expect(flip.inline).toBe(true);
    expect(at.inline).toBe(780);
  });

  it('keeps a popup wider than the room on either side inside the window', () => {
    const { triggerEl, popupEl } = setup(box(450, 50, 80, 30), box(0, 0, 900, 150));
    expect(placeBeside(triggerEl, popupEl, 'start').at.inline).toBe(96);
  });

  it('measures the inline inset from the right edge in right-to-left text', () => {
    // The trigger's inline start is its right edge (at 180, so 820 from the window's right).
    const { triggerEl, popupEl } = setup(box(100, 50, 80, 30), box(0, 0, 60, 150), 'rtl');
    const { flip, at } = placeBeside(triggerEl, popupEl, 'start');
    expect(flip.inline).toBe(false);
    expect(at.inline).toBe(820);
  });
});

describe('insetStyle', () => {
  it('turns insets into logical inline styles, and nothing into none', () => {
    expect(insetStyle({ block: 12, inline: 34 })).toEqual({
      insetBlockStart: '12px',
      insetInlineStart: '34px',
    });
    expect(insetStyle(undefined)).toBeUndefined();
  });
});
