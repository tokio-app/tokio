import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { Input, SettledInput, Textarea } from "./Input";

describe("Input", () => {
  it("is a text input by default", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Input placeholder="@username" onChange={onChange} />);

    const input = screen.getByPlaceholderText("@username");
    expect(input).toHaveAttribute("type", "text");

    await user.type(input, "ab");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("keeps its own type and adds its class to the shared one", () => {
    render(<Input type="number" className="level" />);

    const input = screen.getByRole("spinbutton");
    expect(input).toHaveClass("level");
    expect(input.classList).toHaveLength(2);
  });

  it("forwards its ref, so variables can be put at its cursor", () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} defaultValue="Hi" />);

    expect(ref.current).toBe(screen.getByRole("textbox"));
  });
});

describe("SettledInput", () => {
  it("reports what's typed on Enter or once it's left, cleaned as it's typed", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const letters = (typed: string) => typed.replace(/\W/g, "");
    const { rerender, unmount } = render(
      <SettledInput value="" clean={letters} onChange={onChange} />,
    );
    const input = screen.getByRole("textbox");

    await user.type(input, "big roses!");
    expect(input).toHaveValue("bigroses");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onChange.mock.calls).toEqual([["bigroses"]]);

    // Left as it was, there's nothing to report
    rerender(
      <SettledInput value="bigroses" clean={letters} onChange={onChange} />,
    );
    await user.type(input, "s{Backspace}");
    await user.tab();
    expect(onChange).toHaveBeenCalledOnce();

    // The panel or dialog around it closes, which fires no blur
    await user.type(input, "2");
    unmount();
    expect(onChange.mock.calls.slice(1)).toEqual([["bigroses2"]]);
  });

  it("drops what's typed when its text changes from outside", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<SettledInput value="a" onChange={onChange} />);
    await user.type(screen.getByRole("textbox"), "b");

    rerender(<SettledInput value="c" onChange={onChange} />);
    expect(screen.getByRole("textbox")).toHaveValue("c");
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Textarea", () => {
  it("is a text area with the input's styles", () => {
    render(<Textarea className="list" placeholder="word1, word2" />);

    const area = screen.getByPlaceholderText("word1, word2");
    expect(area.tagName).toBe("TEXTAREA");
    expect(area).toHaveClass("list");
    expect(area.classList).toHaveLength(3);
  });
});
