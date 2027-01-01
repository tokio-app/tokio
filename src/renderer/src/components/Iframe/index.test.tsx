import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  PREVIEW_HOLD,
  PREVIEW_MUTE,
  PREVIEW_PLAY,
  PREVIEW_READY,
  PREVIEW_UNMUTE,
} from "@/common/util";
import { RestingContext } from "@/context/resting";
import { Iframe } from ".";

const frame = () => screen.getByTitle<HTMLIFrameElement>("Viewer for gift-jar");
const src = () => frame().getAttribute("src");

describe("Iframe", () => {
  it("loads a Windows path through local-resource:", () => {
    render(
      <Iframe
        name="gift-jar"
        source="C:\Users\me\.tokio\overlays\gift-jar\index.html"
      />,
    );

    expect(src()).toBe(
      "local-resource:///C:/Users/me/.tokio/overlays/gift-jar/index.html",
    );
  });

  it("keeps a leading slash and encodes spaces", () => {
    render(
      <Iframe
        name="gift-jar"
        source="/home/my user/.tokio/overlays/gift-jar/index.html"
      />,
    );

    expect(src()).toBe(
      "local-resource:///home/my%20user/.tokio/overlays/gift-jar/index.html",
    );
  });

  // Windows allows # in user names
  it("keeps a # in folder names as part of the path", () => {
    render(
      <Iframe
        name="gift-jar"
        source="C:\Users\Me#1\.tokio\overlays\gift-jar\index.html"
      />,
    );

    const url = new URL(src()!);
    expect(decodeURIComponent(url.pathname)).toBe(
      "/C:/Users/Me#1/.tokio/overlays/gift-jar/index.html",
    );
  });

  it("keeps a ? in folder names as part of the path", () => {
    render(<Iframe name="gift-jar" source="/home/what?/overlays/index.html" />);

    const url = new URL(src()!);
    expect(url.search).toBe("");
    expect(decodeURIComponent(url.pathname)).toBe(
      "/home/what?/overlays/index.html",
    );
  });

  it("names the frame after the overlay, so previews can be posted to", () => {
    render(<Iframe name="gift-jar" source="C:\overlays\index.html" />);

    expect(frame()).toHaveAttribute("name", "TOKIO_APP-gift-jar");
  });

  it("stays hidden behind a loader until it loads", () => {
    const onLoad = vi.fn();
    render(
      <Iframe
        name="gift-jar"
        source="C:\overlays\index.html"
        onLoad={onLoad}
      />,
    );
    expect(frame()).not.toBeVisible();
    expect(screen.getByRole("status", { name: "Loading" })).toBeVisible();

    fireEvent.load(frame());

    expect(frame()).toBeVisible();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(onLoad).toHaveBeenCalledOnce();
  });

  it("shows the overlay once its page says it's ready, before load", () => {
    const onLoad = vi.fn();
    render(
      <Iframe
        name="gift-jar"
        source="C:\overlays\index.html"
        onLoad={onLoad}
      />,
    );

    // Another window's message changes nothing
    const ready = (source: Window | null) =>
      fireEvent(
        window,
        new MessageEvent("message", { data: PREVIEW_READY, source }),
      );
    ready(window);
    expect(frame()).not.toBeVisible();

    ready(frame().contentWindow);

    expect(frame()).toBeVisible();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(onLoad).toHaveBeenCalledOnce();
  });

  it("passes its ref to the frame", () => {
    const ref = createRef<HTMLIFrameElement>();
    render(
      <Iframe ref={ref} name="gift-jar" source="C:\overlays\index.html" />,
    );

    expect(ref.current).toBe(frame());
  });

  it("unloads its page while the window rests, then loads a new one", () => {
    const ref = createRef<HTMLIFrameElement>();
    const onLoad = vi.fn();
    const ui = (resting: boolean) => (
      <RestingContext value={resting}>
        <Iframe
          ref={ref}
          name="gift-jar"
          source="C:\overlays\index.html"
          onLoad={onLoad}
        />
      </RestingContext>
    );
    const { rerender } = render(ui(false));
    const before = frame();
    fireEvent.load(before);

    rerender(ui(true));
    expect(screen.queryByTitle("Viewer for gift-jar")).not.toBeInTheDocument();
    expect(ref.current).toBeNull();

    rerender(ui(false));
    expect(frame()).not.toBe(before);
    expect(ref.current).toBe(frame());
    expect(frame()).not.toBeVisible();
    expect(screen.getByRole("status", { name: "Loading" })).toBeVisible();
    fireEvent.load(frame());
    expect(frame()).toBeVisible();
    expect(onLoad).toHaveBeenCalledTimes(2);
  });

  it("tells each page to stand still, and to play again", () => {
    const ui = (still?: boolean, resting = false) => (
      <RestingContext value={resting}>
        <Iframe name="gift-jar" source="C:\overlays\index.html" still={still} />
      </RestingContext>
    );
    const { rerender } = render(ui(true));
    const spy = () => vi.spyOn(frame().contentWindow!, "postMessage");
    let posted = spy();
    fireEvent.load(frame());
    expect(posted.mock.calls).toEqual([[PREVIEW_HOLD, "*"]]);

    rerender(ui(false));
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_PLAY, "*");
    rerender(ui(true));
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_HOLD, "*");

    // The window's rest ends with a new page, which plays until it's told
    rerender(ui(true, true));
    rerender(ui(true));
    posted = spy();
    fireEvent.load(frame());
    expect(posted.mock.calls).toEqual([[PREVIEW_HOLD, "*"]]);
  });

  it("opens muted and follows its sound, once it may be silent", () => {
    const ui = (sound?: boolean, resting = false) => (
      <RestingContext value={resting}>
        <Iframe name="gift-jar" source="C:\overlays\index.html" sound={sound} />
      </RestingContext>
    );
    const { rerender } = render(ui(false));
    const muted = "local-resource:///C:/overlays/index.html?muted";
    expect(src()).toBe(muted);
    const spy = () => vi.spyOn(frame().contentWindow!, "postMessage");
    let posted = spy();
    fireEvent.load(frame());
    expect(posted).not.toHaveBeenCalled();

    // The same page: another URL would start it over
    rerender(ui(true));
    expect(src()).toBe(muted);
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_UNMUTE, "*");
    rerender(ui(false));
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_MUTE, "*");

    // The window's rest ends with a new page, muted until it's told
    rerender(ui(true, true));
    rerender(ui(true));
    posted = spy();
    fireEvent.load(frame());
    expect(posted.mock.calls).toEqual([[PREVIEW_UNMUTE, "*"]]);
  });

  it("asks main to leave out the preview's background when transparent", () => {
    render(
      <Iframe name="gift-jar" source="C:\overlays\index.html" transparent />,
    );

    expect(src()).toBe("local-resource:///C:/overlays/index.html?transparent");
  });

  it("asks for both, transparent and muted", () => {
    render(
      <Iframe
        name="gift-jar"
        source="C:\overlays\index.html"
        transparent
        sound={false}
      />,
    );

    expect(src()).toBe(
      "local-resource:///C:/overlays/index.html?transparent&muted",
    );
  });

  it("keeps a ? in the path apart from the transparent query", () => {
    render(
      <Iframe
        name="gift-jar"
        source="/home/what?/overlays/index.html"
        transparent
      />,
    );

    const url = new URL(src()!);
    expect(url.search).toBe("?transparent");
    expect(decodeURIComponent(url.pathname)).toBe(
      "/home/what?/overlays/index.html",
    );
  });
});
