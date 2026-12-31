import { act, fireEvent } from "@testing-library/react";

// jsdom has no layout, these fill the gaps the renderer runs into. They're
// assigned instead of stubbed, since unstubGlobals would undo vi.stubGlobal.

// The virtualized lists (Select) render no rows at zero size.
Object.defineProperties(HTMLElement.prototype, {
  offsetHeight: { configurable: true, get: () => 600 },
  offsetWidth: { configurable: true, get: () => 600 },
});

// useSoundSearch scrolls its list, and the router can scroll the window.
Element.prototype.scrollTo = () => {};
// The tour scrolls the piece it lights into view
Element.prototype.scrollIntoView = () => {};
globalThis.scrollTo = () => {};

// Overlay Studio measures a text's words with a range, which jsdom can't lay
// out: a test spies on it for a size.
Range.prototype.getBoundingClientRect = () => new DOMRect();

// jsdom doesn't play media, and logs an error for each player that
// releaseOnUnmount frees, or that Overlay Studio's stage plays.
HTMLMediaElement.prototype.load = () => {};
HTMLMediaElement.prototype.pause = () => {};
HTMLMediaElement.prototype.play = () => Promise.resolve();

// jsdom has no cameras: this lists none and opens none. Spy on its methods
// for some, and dispatch "devicechange" on it.
Object.defineProperty(navigator, "mediaDevices", {
  configurable: true,
  value: Object.assign(new EventTarget(), {
    enumerateDevices: async (): Promise<MediaDeviceInfo[]> => [],
    getUserMedia: async (): Promise<MediaStream> => {
      throw new DOMException("No camera", "NotFoundError");
    },
  }),
});

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const observers = new Set<FakeIntersectionObserver>();

class FakeIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly thresholds = [0];
  readonly targets = new Set<Element>();

  constructor(readonly callback: IntersectionObserverCallback) {}

  observe(target: Element) {
    this.targets.add(target);
    observers.add(this);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
    observers.delete(this);
  }

  takeRecords() {
    return [];
  }
}

globalThis.IntersectionObserver = FakeIntersectionObserver;

/**
 * Scrolls every observed element into view, e.g. the sentinel at the end of
 * an infinite list, or out of it.
 */
export function intersect(isIntersecting = true) {
  act(() => {
    for (const observer of [...observers]) {
      const entries = [...observer.targets].map(
        (target): IntersectionObserverEntry => {
          const rect = target.getBoundingClientRect();
          return {
            target,
            isIntersecting,
            intersectionRatio: isIntersecting ? 1 : 0,
            boundingClientRect: rect,
            intersectionRect: isIntersecting ? rect : new DOMRect(),
            rootBounds: null,
            time: performance.now(),
          };
        },
      );
      if (entries.length > 0) observer.callback(entries, observer);
    }
  });
}

/** Types `value` in a field that reports it once it's left. */
export function typeAndLeave(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}
