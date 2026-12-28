import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSlowMotion } from "./useSlowMotion";

// jsdom has no animations
const animation = () => ({ currentTime: 0 as number | null, pause: vi.fn() });
let moving: ReturnType<typeof animation>[];
const getAnimations = vi.fn(() => moving);

function Probe({ on = true, ms }: { on?: boolean; ms?: number }) {
  const slowly = useSlowMotion(ms);
  return <span ref={on ? slowly : undefined} />;
}

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("useSlowMotion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    moving = [animation(), animation()];
    getAnimations.mockClear();
    Object.defineProperty(Element.prototype, "getAnimations", {
      configurable: true,
      value: getAnimations,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(Element.prototype, "getAnimations");
  });

  it("stops the animations' own clock and moves them by a timer", () => {
    render(<Probe ms={100} />);
    expect(getAnimations).toHaveBeenCalledWith({ subtree: true });
    for (const { pause } of moving) expect(pause).toHaveBeenCalledOnce();

    pass(99);
    expect(moving.map((a) => a.currentTime)).toEqual([0, 0]);
    pass(201);
    expect(moving.map((a) => a.currentTime)).toEqual([300, 300]);
  });

  it("stops with its element", () => {
    const { rerender, unmount } = render(<Probe ms={100} />);
    rerender(<Probe ms={100} on={false} />);
    pass(500);
    expect(moving[0].currentTime).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    rerender(<Probe ms={100} />);
    pass(100);
    expect(moving[0].currentTime).toBe(100);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds still while nobody sees the window", () => {
    render(<Probe ms={100} />);
    document.documentElement.dataset.window = "hidden";
    pass(500);
    expect(moving[0].currentTime).toBe(0);

    delete document.documentElement.dataset.window;
    pass(100);
    expect(moving[0].currentTime).toBe(100);
  });

  it("leaves alone what the CSS took away, as less motion does", () => {
    render(<Probe ms={100} />);
    moving[0].currentTime = null;
    pass(100);
    expect(moving.map((a) => a.currentTime)).toEqual([null, 100]);
  });

  it("keeps no timer for an element that doesn't move", () => {
    moving = [];
    render(<Probe />);
    expect(vi.getTimerCount()).toBe(0);
  });
});
