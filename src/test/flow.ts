import { fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * jsdom lays nothing out, and React Flow draws no arrow and starts no drag until
 * it has measured its cards. This gives every element the size it would have, on
 * a 1200 by 700 screen, and drags with the same mouse events a hand makes.
 */

export const SCREEN = { width: 1200, height: 700 };
const CARD = { width: 240, height: 76 };

const sizeOf = (element: Element): { width: number; height: number } => {
  if (!(element instanceof HTMLElement)) return SCREEN;
  if (element.classList.contains('react-flow__node')) {
    const box = { width: Number.parseFloat(element.style.width), height: Number.parseFloat(element.style.height) };
    return Number.isNaN(box.width) ? CARD : box;
  }
  if (element.classList.contains('react-flow__handle')) return { width: 12, height: 12 };
  return SCREEN;
};

class Observer {
  constructor(private readonly seen: ResizeObserverCallback) {}
  observe(target: Element) {
    this.seen([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}

class Matrix {
  readonly m22: number;
  constructor(transform?: string) {
    this.m22 = Number(/scale\(([\d.]+)\)/.exec(transform ?? '')?.[1] ?? 1);
  }
}

export function layOutFlow(): void {
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('DOMMatrixReadOnly', Matrix);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return sizeOf(this).width;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return sizeOf(this).height;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, 0, sizeOf(this).width, sizeOf(this).height);
  });
  // The drag library listens on the window an event names; jsdom's events name none.
  vi.spyOn(UIEvent.prototype, 'view', 'get').mockReturnValue(window);
  Object.assign(SVGElement.prototype, { getBBox: () => ({ x: 0, y: 0, width: 0, height: 0 }) });
}

/** Presses on `handle`, moves by the distance on the screen in steps, and lets go. */
export function dragBy(handle: Element, dx: number, dy: number): void {
  const at = (x: number, y: number) => ({ clientX: 100 + x, clientY: 100 + y, button: 0, buttons: 1, bubbles: true });
  fireEvent.mouseDown(handle, at(0, 0));
  // A hand's first few pixels only start the drag; they are not part of it.
  const start = 4 / Math.hypot(dx, dy);
  for (const part of [start, 0.5, 1]) fireEvent.mouseMove(document, at(dx * part, dy * part));
  fireEvent.mouseUp(document, at(dx, dy));
}
