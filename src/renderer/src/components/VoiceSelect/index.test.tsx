import { APP_EVENTS, APP_EVENTS_RESPONSE, VoiceData } from "@/common/types";
import { voiceSample } from "@/helper/voices";
import { engine, failure, voice } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderWithProviders } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VoiceSelect } from ".";
import styles from "./voiceselect.module.css";

const ENGINES = [
  engine("edge", "Edge"),
  engine("windows", "Windows"),
  engine("tiktok", "TikTok", "voiceKeys.sessionId"),
];

const VOICES = [
  voice("Zed", "es-MX"),
  voice("Ana", "es-MX", "windows"),
  voice("Bob", "en-US"),
  voice("Aria", "en-US"),
  voice("Amy", "en-GB"),
];
const NAMES = VOICES.map((v) => v.name);

const FILTERS = { speed: 1.2, pitch: 0.8 };
const data = new Uint8Array([1, 2, 3]);

function setup(value = voice("Aria")) {
  const onChange = vi.fn();
  const view = renderWithProviders(
    <VoiceSelect value={value} filters={FILTERS} onChange={onChange} />,
  );
  // The field is the only thing rendered in place, the picker is portaled
  const field = within(view.container).getByRole("button");
  return { ...view, onChange, field, queue: view.audio.queue("voice-preview") };
}

const voicesLoaded = (voices: VoiceData[] = VOICES) =>
  send(APP_EVENTS_RESPONSE.GET_VOICES, {
    success: true,
    voices,
    engines: ENGINES,
  });

const dialog = () => screen.queryByRole("dialog");
const picker = () => within(screen.getByRole("dialog"));

// Voice names in the picker's list, in order
const listed = () =>
  picker()
    .queryAllByRole("button")
    .map((button) => button.title)
    .filter((title) => NAMES.includes(title));

// A row of the picker, by its voice's name
const row = (name: string) => within(picker().getByTitle(name).parentElement!);

// A Select's options are portaled to the body, outside the picker
const option = (text: string) =>
  screen.getAllByText(text).find((el) => !dialog()?.contains(el))!;

const previewId = (v: VoiceData, n = 1) =>
  `voice-preview:${n}:${v.engine}|${v.lang}|${v.name}`;

// Answers the voice's last request, the one `nth` picks, or one never sent
const previewed = (
  v: VoiceData,
  reply: object = { success: true, data },
  nth = -1,
) =>
  send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
    success: true,
    id:
      sent(APP_EVENTS.GET_TTS_TEST)
        .filter((req) => req.voice?.name === v.name)
        .at(nth)?.id ?? previewId(v),
    ...reply,
  });

async function openPicker() {
  const view = setup();
  await voicesLoaded();
  await view.user.click(view.field);
  return view;
}

describe("VoiceSelect", () => {
  it("shows the voice, with its engine once the voices load", async () => {
    const { field } = setup();
    expect(sent(APP_EVENTS.GET_VOICES)).toHaveLength(1);
    expect(field).toHaveAttribute("title", "Aria");
    expect(field).toHaveTextContent("AriaEnglish (United States)");
    expect(field).not.toHaveTextContent("Edge");

    await voicesLoaded();

    expect(field).toHaveTextContent("English (United States) · Edge");
  });

  it("ignores a failed voice list", async () => {
    const { user, field } = setup();

    await send(APP_EVENTS_RESPONSE.GET_VOICES, failure());
    await user.click(field);

    expect(picker().getByText("No voices available.")).toBeInTheDocument();
  });

  it("opens the picker over everything else", async () => {
    const { user, field, container } = setup();
    expect(dialog()).not.toBeInTheDocument();

    await user.click(field);

    expect(
      picker().getByRole("heading", { name: "Select a voice" }),
    ).toBeInTheDocument();
    expect(container).not.toContainElement(dialog());
    expect(picker().getByPlaceholderText("Search voices...")).toHaveFocus();
  });

  it("says it opens a dialog, which marks the current voice and names its filters", async () => {
    const { field } = await openPicker();

    expect(field).toHaveAttribute("aria-haspopup", "dialog");
    expect(picker().getByTitle("Aria")).toHaveAttribute("aria-current", "true");
    expect(picker().getByTitle("Bob")).not.toHaveAttribute("aria-current");
    expect(picker().getByRole("combobox", { name: "Engine" })).toBeVisible();
    expect(picker().getByRole("combobox", { name: "Language" })).toBeVisible();
  });

  it("picks a voice and closes", async () => {
    const { user, onChange } = await openPicker();

    await user.click(picker().getByTitle("Bob"));

    expect(onChange).toHaveBeenCalledWith(voice("Bob", "en-US"));
    expect(dialog()).not.toBeInTheDocument();
  });

  it("closes with Cancel without picking", async () => {
    const { user, onChange } = await openPicker();

    await user.click(picker().getByRole("button", { name: "Cancel" }));

    expect(dialog()).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lists the voices by language and engine, then name", async () => {
    await openPicker();

    expect(listed()).toEqual(["Amy", "Aria", "Bob", "Zed", "Ana"]);
    expect(row("Ana").getByText("Spanish (Mexico) · Windows")).toBeVisible();
  });

  it("searches names, languages and engines", async () => {
    const { user } = await openPicker();
    const search = picker().getByPlaceholderText("Search voices...");

    await user.type(search, "  BO ");
    expect(listed()).toEqual(["Bob"]);

    await user.clear(search);
    await user.type(search, "spanish");
    expect(listed()).toEqual(["Zed", "Ana"]);

    await user.clear(search);
    await user.type(search, "windows");
    expect(listed()).toEqual(["Ana"]);

    await user.clear(search);
    await user.type(search, "zzz");
    expect(listed()).toEqual([]);
    expect(picker().getByText("No voices match.")).toBeInTheDocument();
  });

  it("narrows the list to an engine", async () => {
    const { user } = await openPicker();

    await user.click(picker().getByText("All engines"));
    // Only engines with voices are offered
    expect(screen.queryByText("TikTok")).not.toBeInTheDocument();
    await user.click(option("Windows"));

    expect(listed()).toEqual(["Ana"]);
  });

  it("narrows the list to a language", async () => {
    const { user } = await openPicker();

    await user.click(picker().getByText("All languages"));
    await user.click(option("English"));

    expect(listed()).toEqual(["Amy", "Aria", "Bob"]);
  });

  it("shows the first matches, wherever the list was scrolled to", async () => {
    const { user } = await openPicker();
    const list = row("Ana").getByTitle("Ana").closest(`.${styles.list}`);
    const scroll = vi.spyOn(Element.prototype, "scrollTo");
    const top = () => {
      expect(scroll).toHaveBeenLastCalledWith({ top: 0 });
      expect(scroll.mock.contexts.at(-1)).toBe(list);
      scroll.mockClear();
    };

    await user.type(picker().getByPlaceholderText("Search voices..."), "a");
    top();
    await user.click(picker().getByRole("combobox", { name: "Engine" }));
    scroll.mockClear();
    await user.click(option("Windows"));
    top();
  });

  it("says when there are no voices", async () => {
    const { user, field } = setup();

    await user.click(field);

    expect(picker().getByText("No voices available.")).toBeInTheDocument();
  });

  describe("previews", () => {
    it("speaks a sample with the voice, loading until it plays", async () => {
      const { user, queue } = await openPicker();
      const bob = voice("Bob", "en-US");

      await user.click(row("Bob").getByRole("button", { name: "Play" }));

      expect(sent(APP_EVENTS.GET_TTS_TEST)).toEqual([
        { id: previewId(bob), text: voiceSample("en-US"), voice: bob },
      ]);
      expect(row("Bob").getByRole("button", { name: "Cancel" })).toBeVisible();

      await previewed(bob);

      expect(queue.enqueue).toHaveBeenCalledWith(data, {
        speed: 1.2,
        pitch: 0.8,
        onEnded: expect.any(Function),
      });
      expect(row("Bob").getByRole("button", { name: "Stop" })).toBeVisible();
    });

    it("ends when the sample ends", async () => {
      const { user, queue } = await openPicker();
      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await previewed(voice("Bob", "en-US"));

      const [, options] = queue.enqueue.mock.calls[0];
      act(() => options?.onEnded?.());

      expect(row("Bob").getByRole("button", { name: "Play" })).toBeVisible();
    });

    it("ends when the sample fails or can't be queued", async () => {
      const { user, queue } = await openPicker();

      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await previewed(voice("Bob", "en-US"), failure());
      expect(row("Bob").getByRole("button", { name: "Play" })).toBeVisible();
      expect(queue.enqueue).not.toHaveBeenCalled();

      queue.enqueue.mockResolvedValueOnce(false);
      await user.click(row("Amy").getByRole("button", { name: "Play" }));
      await previewed(voice("Amy", "en-GB"));
      expect(row("Amy").getByRole("button", { name: "Play" })).toBeVisible();
    });

    it("ignores samples it didn't ask for", async () => {
      const { user, queue } = await openPicker();
      await user.click(row("Bob").getByRole("button", { name: "Play" }));

      // The TTS page's tester, and a preview of another voice
      await send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
        success: true,
        id: "tts-test",
        data,
      });
      await previewed(voice("Aria", "en-US"));

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(row("Bob").getByRole("button", { name: "Cancel" })).toBeVisible();
    });

    it("replaces a preview that's still loading", async () => {
      const { user, queue } = await openPicker();

      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await user.click(row("Amy").getByRole("button", { name: "Play" }));
      await previewed(voice("Bob", "en-US"));

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(row("Bob").getByRole("button", { name: "Play" })).toBeVisible();
      expect(row("Amy").getByRole("button", { name: "Cancel" })).toBeVisible();

      await previewed(voice("Amy", "en-GB"));
      expect(queue.enqueue).toHaveBeenCalledOnce();
    });

    it("stops the voice playing when it's played again", async () => {
      const { user, queue } = await openPicker();
      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await previewed(voice("Bob", "en-US"));
      queue.stop.mockClear();

      await user.click(row("Bob").getByRole("button", { name: "Stop" }));

      expect(queue.stop).toHaveBeenCalled();
      expect(row("Bob").getByRole("button", { name: "Play" })).toBeVisible();
      expect(sent(APP_EVENTS.GET_TTS_TEST)).toHaveLength(1);
    });

    it("ignores the reply to a request stopped before the voice was played again", async () => {
      const { user, queue } = await openPicker();
      const bob = voice("Bob", "en-US");
      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await user.click(row("Bob").getByRole("button", { name: "Cancel" }));
      await user.click(row("Bob").getByRole("button", { name: "Play" }));

      await previewed(bob, undefined, 0);

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(row("Bob").getByRole("button", { name: "Cancel" })).toBeVisible();

      await previewed(bob);

      const [first, second] = sent(APP_EVENTS.GET_TTS_TEST);
      expect(second.id).not.toBe(first.id);
      expect(queue.enqueue).toHaveBeenCalledOnce();
    });

    it("cancels a preview that's loading", async () => {
      const { user, queue } = await openPicker();
      await user.click(row("Bob").getByRole("button", { name: "Play" }));

      await user.click(row("Bob").getByRole("button", { name: "Cancel" }));
      await previewed(voice("Bob", "en-US"));

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(row("Bob").getByRole("button", { name: "Play" })).toBeVisible();
    });

    it("ignores a reply from before the picker closed, once it's open again", async () => {
      const { user, queue, field } = await openPicker();
      const bob = voice("Bob", "en-US");
      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await user.keyboard("{Escape}");
      expect(dialog()).not.toBeInTheDocument();
      await user.click(field);
      await user.click(row("Bob").getByRole("button", { name: "Play" }));

      await previewed(bob, undefined, 0);

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(row("Bob").getByRole("button", { name: "Cancel" })).toBeVisible();
    });

    it("stops when the picker closes", async () => {
      const { user, queue } = await openPicker();
      await user.click(row("Bob").getByRole("button", { name: "Play" }));
      await previewed(voice("Bob", "en-US"));
      queue.stop.mockClear();

      await user.click(picker().getByRole("button", { name: "Cancel" }));

      expect(queue.stop).toHaveBeenCalled();
    });

    // After the others: they count their requests from the first
    it("speaks a multilingual voice's sample in the window's language", async () => {
      const { user, field } = setup();
      const clone = voice("Clone", "mul", "elevenlabs");
      await voicesLoaded([...VOICES, clone]);
      await user.click(field);

      await user.click(row("Clone").getByRole("button", { name: "Play" }));

      expect(sent(APP_EVENTS.GET_TTS_TEST)).toEqual([
        { id: expect.any(String), text: voiceSample("en"), voice: clone },
      ]);
    });

    it("speaks a multilingual voice's sample in the picked language", async () => {
      const { user, field } = setup();
      const clone = voice("Clone", "mul", "elevenlabs");
      await voicesLoaded([...VOICES, clone]);
      await user.click(field);
      await user.click(picker().getByText("All languages"));
      await user.click(option("Spanish"));

      await user.click(row("Clone").getByRole("button", { name: "Play" }));

      expect(sent(APP_EVENTS.GET_TTS_TEST).at(-1)).toEqual({
        id: expect.any(String),
        text: voiceSample("es"),
        voice: clone,
      });
    });
  });
});
