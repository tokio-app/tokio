import { StudioOverlay } from "@/common/schemas";
import { studioOverlay } from "@test/fixtures";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useHistory } from "./useHistory";

// The editor's overlay and its history, on `version` from outside
function setup() {
  const hook = renderHook(
    ({ version }) => {
      const [overlay, setOverlay] = useState<StudioOverlay>(
        studioOverlay("Main"),
      );
      const history = useHistory(overlay, setOverlay, "", version);
      return { overlay, setOverlay, history };
    },
    { initialProps: { version: 0 } },
  );
  const rename = (name: string) =>
    act(() => hook.result.current.history.change((o) => ({ ...o, name })));
  const name = () => hook.result.current.overlay.name;
  return { ...hook, rename, name };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useHistory", () => {
  it("starts a step on the first change after a version from outside, however soon", () => {
    // Every change in the same instant, from the same control
    vi.spyOn(Date, "now").mockReturnValue(1000);
    const { result, rerender, rename, name } = setup();
    rename("Mine");

    // An MCP edit: the steps before it start over
    act(() => result.current.setOverlay((o) => ({ ...o, name: "From MCP" })));
    rerender({ version: 1 });
    expect(result.current.history.canUndo).toBe(false);

    rename("Mine again");
    expect(result.current.history.canUndo).toBe(true);
    act(() => result.current.history.undo());
    expect(name()).toBe("From MCP");
  });
});
