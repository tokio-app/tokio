import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ComponentProps, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NumberInput } from "./NumberInput";

// Holds the value, like a settings page does
function Field({
  initial = 10,
  onChange,
  ...props
}: { initial?: number } & Partial<ComponentProps<typeof NumberInput>>) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <NumberInput
        aria-label="Cooldown"
        {...props}
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button onClick={() => setValue(30)}>Load</button>
    </>
  );
}

const field = () => screen.getByRole("spinbutton", { name: "Cooldown" });

describe("NumberInput", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("can be emptied and typed again", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await user.clear(field());
    expect(field()).toHaveValue(null);
    expect(onChange).not.toHaveBeenCalled();

    await user.type(field(), "5");
    expect(field()).toHaveValue(5);
    expect(onChange).toHaveBeenLastCalledWith(5);
  });

  it("shows the last value again when left empty", async () => {
    const user = userEvent.setup();
    render(<Field />);

    await user.clear(field());
    await user.tab();

    expect(field()).toHaveValue(10);
  });

  it("only reports numbers within its limits", () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} min={1} max={50} integer />);

    // Whole values, typing "51" would report the 5 on the way
    for (const value of ["0", "51", "2.5", "-3"]) {
      fireEvent.change(field(), { target: { value } });
    }
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(field(), { target: { value: "25" } });
    expect(onChange).toHaveBeenLastCalledWith(25);
  });

  it("says while its text is a value it doesn't take", async () => {
    const user = userEvent.setup();
    render(<Field min={1} max={50} integer />);
    expect(field()).not.toHaveAttribute("aria-invalid");
    await user.click(field());

    fireEvent.change(field(), { target: { value: "51" } });
    expect(field()).toBeInvalid();

    fireEvent.change(field(), { target: { value: "" } });
    expect(field()).not.toHaveAttribute("aria-invalid");

    fireEvent.change(field(), { target: { value: "0" } });
    expect(field()).toBeInvalid();
    // Leaving it puts the last value back
    await user.tab();
    expect(field()).toHaveValue(10);
    expect(field()).not.toHaveAttribute("aria-invalid");
  });

  it("takes fractions unless it's for whole numbers", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await user.clear(field());
    await user.type(field(), "1.5");

    expect(onChange).toHaveBeenLastCalledWith(1.5);
  });

  it("drags its value while pressed, a px a step, ten with Shift", () => {
    Element.prototype.setPointerCapture = vi.fn();
    const onChange = vi.fn();
    render(<Field onChange={onChange} scrub integer min={0} max={40} />);

    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    // Not in the field yet
    expect(fireEvent.mouseDown(field())).toBe(false);
    // A click until it moves 3 px
    fireEvent.pointerMove(field(), { clientX: 102 });
    expect(onChange).not.toHaveBeenCalled();
    expect(field().className).not.toMatch(/scrubbing/);
    fireEvent.pointerMove(field(), { clientX: 125 });
    expect(field()).toHaveValue(35);
    // Dragging, its cursor a double arrow at once
    expect(field().className).toMatch(/scrubbing/);
    // Held at its max, and back down from there at once
    fireEvent.pointerMove(field(), { clientX: 126, shiftKey: true });
    expect(field()).toHaveValue(40);
    fireEvent.pointerMove(field(), { clientX: 120 });
    expect(field()).toHaveValue(34);
    fireEvent.pointerUp(field());

    expect(onChange.mock.calls).toEqual([[35], [40], [34]]);
    expect(field().className).not.toMatch(/scrubbing/);
    expect(field()).not.toHaveFocus();
  });

  it("reports a settled field's number on Enter or once it's left, never half of it", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Field onChange={onChange} settle integer min={1} />);

    await user.clear(field());
    await user.type(field(), "1000");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onChange.mock.calls).toEqual([[1000]]);

    await user.clear(field());
    await user.type(field(), "50");
    await user.tab();
    expect(field()).toHaveValue(50);
    expect(onChange.mock.calls.slice(1)).toEqual([[50]]);

    // Cleared again, what was typed before is gone too
    await user.type(field(), "0");
    await user.clear(field());
    await user.tab();
    expect(field()).toHaveValue(50);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  // Not user-event, which types into its own copy of the text
  it.each([
    ["0.05", ["0", "0.0", "0.05"]],
    ["200, from 100 with its first digit deleted", ["00", "200"]],
  ])("keeps a settled field's text as it's typed: %s", (_, steps) => {
    const onChange = vi.fn();
    render(<Field initial={100} onChange={onChange} settle min={0} />);

    for (const value of steps) {
      fireEvent.change(field(), { target: { value } });
      expect(field()).toHaveDisplayValue(value);
    }
    fireEvent.blur(field());

    expect(onChange.mock.calls).toEqual([[Number(steps.at(-1))]]);
  });

  it("forgets what a settled field holds when its value changes from outside", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const field = (value: number) => (
      <NumberInput settle value={value} onChange={onChange} />
    );
    const { rerender } = render(field(10));
    await user.type(screen.getByRole("spinbutton"), "5");

    rerender(field(30));
    expect(screen.getByRole("spinbutton")).toHaveValue(30);
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports what a settled field holds when it goes with the focus in it", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { unmount } = render(<Field onChange={onChange} settle />);
    await user.type(field(), "5");

    unmount();

    expect(onChange.mock.calls).toEqual([[105]]);
  });

  it("reports a settled field's drag as it ends", () => {
    Element.prototype.setPointerCapture = vi.fn();
    const onChange = vi.fn();
    render(<Field onChange={onChange} settle scrub integer />);

    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    fireEvent.pointerMove(field(), { clientX: 120 });
    fireEvent.pointerMove(field(), { clientX: 125 });
    expect(field()).toHaveValue(35);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(field());

    expect(onChange.mock.calls).toEqual([[35]]);
  });

  it("shows the double arrow on a press held a moment, not on a click", () => {
    vi.useFakeTimers();
    Element.prototype.setPointerCapture = vi.fn();
    render(<Field scrub />);

    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    act(() => vi.advanceTimersByTime(150));
    fireEvent.pointerUp(field());
    act(() => vi.advanceTimersByTime(500));
    expect(field().className).not.toMatch(/scrubbing/);

    act(() => field().blur());
    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    act(() => vi.advanceTimersByTime(250));
    expect(field().className).toMatch(/scrubbing/);
  });

  it("stops a drag at its least value with no most", () => {
    Element.prototype.setPointerCapture = vi.fn();
    render(<Field scrub integer min={5} />);

    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    fireEvent.pointerMove(field(), { clientX: 50 });

    expect(field()).toHaveValue(5);
  });

  it("types in a dragged field after a click, and drags nothing while typed in", () => {
    Element.prototype.setPointerCapture = vi.fn();
    const onChange = vi.fn();
    render(<Field onChange={onChange} scrub />);

    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    fireEvent.pointerUp(field());
    expect(field()).toHaveFocus();

    // Pressed again, it selects text as any field does
    fireEvent.pointerDown(field(), { button: 0, clientX: 100 });
    expect(fireEvent.mouseDown(field())).toBe(true);
    fireEvent.pointerMove(field(), { clientX: 150 });
    fireEvent.pointerUp(field());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows a value set from outside", async () => {
    const user = userEvent.setup();
    render(<Field />);

    await user.click(screen.getByRole("button", { name: "Load" }));

    expect(field()).toHaveValue(30);
  });
});
