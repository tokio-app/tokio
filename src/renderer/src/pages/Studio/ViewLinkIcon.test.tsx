import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ViewLinkIcon } from "./ViewLinkIcon";

describe("ViewLinkIcon", () => {
  it("draws its view's canvas giving way around a link, with a mask of its own", () => {
    const { container } = render(
      <>
        <ViewLinkIcon size="portrait" />
        <ViewLinkIcon size="landscape" />
      </>,
    );
    const icons = [...container.querySelectorAll(":scope > svg")];
    const canvases = icons.map((icon) => icon.querySelector(":scope > rect")!);
    const masks = icons.map((icon) => icon.querySelector("mask")!.id);
    // Two on one row, as an overlay with both views has
    expect(new Set(masks).size).toBe(2);
    canvases.forEach((canvas, at) => {
      expect(canvas.getAttribute("mask")).toBe(`url(#${masks[at]})`);
    });
    const [[width, height], [wide, low]] = canvases.map((canvas) =>
      ["width", "height"].map((side) => Number(canvas.getAttribute(side))),
    );
    expect(height).toBeGreaterThan(width);
    expect(wide).toBeGreaterThan(low);
  });
});
