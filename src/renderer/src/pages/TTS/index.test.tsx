import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { typeAndLeave } from "@test/dom";
import {
  engine,
  failure,
  profileReply,
  settingsReply,
  voice,
} from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { section } from "@test/queries";
import { renderWithProviders } from "@test/render";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TTS } from ".";

const aria = voice("en-US-AriaNeural");
const guy = voice("en-US-GuyNeural");
const data = new Uint8Array([1, 2, 3]);

const loaded = profileReply((p) => {
  p.tts.voice = aria;
  p.tts.filters = { speed: 1.5, pitch: 0.8, volume: 70 };
  p.tts.format = {
    template: "{username} says {comment}",
    trigger: { mode: "custom", value: "!say" },
    remove_emojis: true,
    translate: false,
  };
  p.tts.replacements = [{ old: "brb", new: "be right back" }];
  p.tts.protection = {
    cooldown: 5,
    queue_length: 20,
    comment_length: 150,
    banned: ["spoiler", "ad"],
  };
});

// The field under a label: the label and its control share a div
const field = (label: string | RegExp) =>
  within(screen.getByText(label).closest("div")!);

const testButton = () => screen.getByRole("button", { name: "Test voice" });
const testMessage = () =>
  screen.getByPlaceholderText("Type a message to hear it...");
const customTrigger = () => screen.getByPlaceholderText("!tts");
const template = () => field("Message template").getByRole("textbox");
const mode = (label: RegExp) => screen.getByRole("radio", { name: label });
const removeEmojis = () =>
  screen.getByRole("checkbox", { name: "Remove emojis" });

async function setup(reply = loaded) {
  const app = renderWithProviders(<TTS />, {
    user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
  });
  await send(APP_EVENTS_RESPONSE.GET_PROFILE, reply);
  return { ...app, queue: app.audio.queue("tts_test") };
}

// The id of the latest test sent: numbered, on across tests
const testId = () => sent(APP_EVENTS.GET_TTS_TEST).at(-1)!.id;

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

// The settings saved once the changes settle
async function saved() {
  await wait(300);
  return sent(APP_EVENTS.UPDATE_TTS_SETTINGS).at(-1)!.settings;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TTS", () => {
  it("asks main for the profile and the voices", () => {
    renderWithProviders(<TTS />);

    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_VOICES)).toHaveLength(1);
  });

  it("fills in the loaded settings", async () => {
    await setup();

    expect(
      screen.getByRole("button", { name: /en-US-AriaNeural/ }),
    ).toBeInTheDocument();
    expect(field("Speed (1.5x)").getByRole("slider")).toHaveValue("1.5");
    expect(field("Pitch (0.8)").getByRole("slider")).toHaveValue("0.8");
    expect(field("Volume (70%)").getByRole("slider")).toHaveValue("70");

    expect(mode(/Custom command/)).toBeChecked();
    expect(customTrigger()).toHaveValue("!say");
    expect(customTrigger()).toBeEnabled();
    expect(template()).toHaveValue("{username} says {comment}");
    expect(removeEmojis()).toBeChecked();

    expect(screen.getByPlaceholderText(/Word to replace/)).toHaveValue("brb");
    expect(screen.getByPlaceholderText(/How it sounds/)).toHaveValue(
      "be right back",
    );

    expect(field("Cooldown").getByRole("spinbutton")).toHaveValue(5);
    expect(field("Max queue length").getByRole("spinbutton")).toHaveValue(20);
    expect(field("Max message length").getByRole("spinbutton")).toHaveValue(
      150,
    );
    expect(screen.getByPlaceholderText("word1, word2, word3...")).toHaveValue(
      "spoiler, ad",
    );
  });

  it("applies the loaded filters to the test queue", async () => {
    const { queue } = await setup();

    expect(queue.setFilters).toHaveBeenCalledWith({
      speed: 1.5,
      pitch: 0.8,
      volume: 0.7,
    });
  });

  it("saves a change 300ms later", async () => {
    const { user } = await setup();

    await user.type(template(), "!");
    await wait(299);
    expect(sent(APP_EVENTS.UPDATE_TTS_SETTINGS)).toEqual([]);

    await wait(1);
    expect(sent(APP_EVENTS.UPDATE_TTS_SETTINGS)).toEqual([
      {
        file: loaded.file,
        settings: {
          ...loaded.profile.tts,
          format: {
            ...loaded.profile.tts.format,
            template: "{username} says {comment}!",
          },
        },
      },
    ]);
  });

  it("tests the voice only with a message", async () => {
    const { user } = await setup();
    expect(testButton()).toBeDisabled();
    // The field comes first, then the button that reads it
    expect(
      testMessage().compareDocumentPosition(testButton()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.type(testMessage(), "Hi");
    expect(testButton()).toBeEnabled();

    await user.clear(testMessage());
    expect(testButton()).toBeDisabled();
  });

  it("tests the voice with the message, loading until main answers", async () => {
    const { user, queue } = await setup();
    const test = testButton();

    await user.type(testMessage(), "Hello chat");
    await user.click(test);

    expect(sent(APP_EVENTS.GET_TTS_TEST)).toEqual([
      {
        id: expect.stringMatching(/^tts-test:\d+$/),
        text: "Hello chat",
        voice: aria,
        settings: loaded.profile.tts,
      },
    ]);
    expect(test).toHaveAttribute("aria-busy", "true");

    await send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
      success: true,
      id: testId(),
      data,
    });

    expect(queue.enqueue).toHaveBeenCalledWith(data);
    expect(test).not.toHaveAttribute("aria-busy");
  });

  it("cuts the test playing when another one comes", async () => {
    const { user, queue } = await setup();
    await user.type(testMessage(), "Hello chat");
    const reply = () =>
      send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
        success: true,
        id: testId(),
        data,
      });

    await user.click(testButton());
    await reply();
    await user.click(testButton());
    await reply();

    const [, second] = queue.enqueue.mock.invocationCallOrder;
    expect(queue.stop).toHaveBeenCalledTimes(2);
    expect(queue.stop.mock.invocationCallOrder[1]).toBeLessThan(second);
  });

  it("stops the test when the page closes", async () => {
    const { user, queue, unmount } = await setup();
    await user.type(testMessage(), "Hello chat");
    await user.click(testButton());
    await send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
      success: true,
      id: testId(),
      data,
    });
    queue.stop.mockClear();

    unmount();

    expect(queue.stop).toHaveBeenCalledOnce();
  });

  it("stops loading without playing when the test fails", async () => {
    const { user, queue } = await setup();
    const test = testButton();
    await user.type(testMessage(), "Hello chat");
    await user.click(test);

    await send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
      ...failure(),
      id: testId(),
    });

    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(test).not.toHaveAttribute("aria-busy");
  });

  it("ignores a test's reply from before the page left, once it's back", async () => {
    const left = await setup();
    await left.user.type(testMessage(), "Hello chat");
    await left.user.click(testButton());
    const old = testId();
    left.unmount();
    const { user, queue } = await setup();
    const test = testButton();
    await user.type(testMessage(), "Hello chat");
    await user.click(test);

    await send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
      success: true,
      id: old,
      data,
    });

    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(test).toHaveAttribute("aria-busy", "true");
  });

  it("ignores test replies meant for voice previews", async () => {
    const { user, queue } = await setup();
    const test = testButton();
    await user.type(testMessage(), "Hello chat");
    await user.click(test);

    await send(APP_EVENTS_RESPONSE.GET_TTS_TEST, {
      success: true,
      id: "voice-preview:edge|en-US|en-US-AriaNeural",
      data,
    });

    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(test).toHaveAttribute("aria-busy", "true");
  });

  it("tests and saves the voice picked from the list", async () => {
    const { user } = await setup();
    await send(APP_EVENTS_RESPONSE.GET_VOICES, {
      success: true,
      voices: [aria, guy],
      engines: [engine("edge", "Edge")],
    });

    await user.click(screen.getByRole("button", { name: /en-US-AriaNeural/ }));
    await user.click(
      within(screen.getByRole("dialog")).getByTitle("en-US-GuyNeural"),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.type(testMessage(), "Hello chat");
    await user.click(testButton());

    expect(sent(APP_EVENTS.GET_TTS_TEST)).toEqual([
      {
        id: expect.stringMatching(/^tts-test:\d+$/),
        text: "Hello chat",
        voice: guy,
        settings: { ...loaded.profile.tts, voice: guy },
      },
    ]);
    expect((await saved()).voice).toEqual(guy);
  });

  it("offers to clone a voice once an engine that clones has a key", async () => {
    const { user } = await setup();
    const eleven = {
      ...engine("ElevenLabs", "ElevenLabs"),
      cloning: { samples: 10, minSeconds: 60, maxSeconds: 120 },
    };
    const tiktok = engine("tiktok", "TikTok", "voiceKeys.sessionId");
    const clone = () => screen.queryByRole("button", { name: "Clone a voice" });
    // Not the voices, which wait for every engine
    expect(sent(APP_EVENTS.GET_VOICE_KEYS)).toHaveLength(1);

    await send(APP_EVENTS_RESPONSE.GET_VOICE_KEYS, {
      success: true,
      engines: [
        { ...tiktok, key: "session" },
        { ...eleven, key: "  " },
      ],
    });
    expect(clone()).not.toBeInTheDocument();

    await send(APP_EVENTS_RESPONSE.GET_VOICE_KEYS, {
      success: true,
      engines: [
        { ...tiktok, key: "" },
        { ...eleven, key: "sk_1" },
      ],
    });
    await user.click(clone()!);

    expect(
      screen.getByRole("dialog", { name: "Clone a voice" }),
    ).toHaveAccessibleDescription(/^ElevenLabs adds the voice/);
  });

  it("tests with the settings on the page, saved or not", async () => {
    const { user } = await setup();
    await user.click(removeEmojis());

    await user.type(testMessage(), "Hello chat");
    await user.click(testButton());

    expect(sent(APP_EVENTS.GET_TTS_TEST).at(-1)?.settings).toEqual({
      ...loaded.profile.tts,
      format: { ...loaded.profile.tts.format, remove_emojis: false },
    });
  });

  it("changes the filters and the test queue's with the sliders", async () => {
    const { queue } = await setup();

    fireEvent.change(field("Speed (1.5x)").getByRole("slider"), {
      target: { value: "1.2" },
    });
    expect(queue.setFilters).toHaveBeenLastCalledWith({ speed: 1.2 });

    fireEvent.change(field("Pitch (0.8)").getByRole("slider"), {
      target: { value: "1.3" },
    });
    expect(queue.setFilters).toHaveBeenLastCalledWith({ pitch: 1.3 });

    fireEvent.change(field("Volume (70%)").getByRole("slider"), {
      target: { value: "40" },
    });
    expect(queue.setFilters).toHaveBeenLastCalledWith({ volume: 0.4 });

    expect(screen.getByText("Speed (1.2x)")).toBeInTheDocument();
    expect(screen.getByText("Pitch (1.3)")).toBeInTheDocument();
    expect(screen.getByText("Volume (40%)")).toBeInTheDocument();
    expect((await saved()).filters).toEqual({
      speed: 1.2,
      pitch: 1.3,
      volume: 40,
    });
  });

  it("sets the trigger of each format mode", async () => {
    const { user } = await setup();

    await user.click(mode(/All messages/));
    expect((await saved()).format.trigger).toEqual({
      mode: "any",
      value: "",
    });
    expect(customTrigger()).toBeDisabled();
    expect(customTrigger()).toHaveValue("");

    await user.click(mode(/starting with a period/));
    expect((await saved()).format.trigger).toEqual({
      mode: "dot",
      value: ".",
    });

    await user.click(mode(/starting with a slash/));
    expect((await saved()).format.trigger).toEqual({
      mode: "slash",
      value: "/",
    });

    await user.click(mode(/Custom command/));
    expect(customTrigger()).toBeEnabled();
    expect(customTrigger()).toHaveValue("!tts");
    expect((await saved()).format.trigger).toEqual({
      mode: "custom",
      value: "!tts",
    });

    typeAndLeave(customTrigger(), "!speak");
    expect((await saved()).format.trigger).toEqual({
      mode: "custom",
      value: "!speak",
    });
  });

  // At its "!", TTS would read every other command in chat
  it("saves the custom command once it's left, never half of it", async () => {
    const { user } = await setup();

    await user.clear(customTrigger());
    for (const key of "!voice") {
      await user.type(customTrigger(), key);
      await wait(300);
    }
    expect(sent(APP_EVENTS.UPDATE_TTS_SETTINGS)).toEqual([]);

    await user.keyboard("{Enter}");
    expect((await saved()).format.trigger).toEqual({
      mode: "custom",
      value: "!voice",
    });
  });

  it("turns emoji removal off", async () => {
    const { user } = await setup();

    await user.click(removeEmojis());

    expect(removeEmojis()).not.toBeChecked();
    expect((await saved()).format.remove_emojis).toBe(false);
  });

  it("reads translations only once Settings has a language", async () => {
    const { user } = await setup();
    const translate = () =>
      screen.getByRole("checkbox", { name: "Read translations" });
    const chip = () => screen.queryByRole("button", { name: "{translation}" });

    // Off, until the settings say
    expect(translate()).toBeDisabled();
    expect(chip()).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Settings → Chat translation" }),
    ).toHaveAttribute("href", "/settings");

    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.translation.language = "es";
      }),
    );

    expect(translate()).toBeEnabled();
    expect(chip()).toBeInTheDocument();
    expect(
      screen.getByText(
        "{comment} is the Spanish translation when a message has one.",
      ),
    ).toBeInTheDocument();

    await user.click(translate());
    expect((await saved()).format.translate).toBe(true);
  });

  it("offers no translations on a profile without TikTok, whose chat alone is translated", async () => {
    await setup(
      profileReply((p) => {
        p.platforms = ["kick"];
      }),
    );
    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.translation.language = "es";
      }),
    );

    expect(
      screen.queryByRole("checkbox", { name: "Read translations" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "{translation}" }),
    ).not.toBeInTheDocument();
  });

  it("adds a clicked variable to the template", async () => {
    const { user } = await setup();

    await user.click(screen.getByRole("button", { name: "{handle}" }));

    expect(template()).toHaveValue("{username} says {comment}{handle}");
    expect((await saved()).format.template).toBe(
      "{username} says {comment}{handle}",
    );
  });

  it("adds, edits and removes replacements", async () => {
    const { user } = await setup(profileReply());
    const replacements = section("Replacements");
    expect(replacements.getByText("No replacements yet.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add replacement" }));
    expect(
      replacements.queryByText("No replacements yet."),
    ).not.toBeInTheDocument();
    expect(replacements.getByPlaceholderText(/Word to replace/)).toHaveValue(
      "",
    );

    await user.type(replacements.getByPlaceholderText(/Word to replace/), "gg");
    await user.type(
      replacements.getByPlaceholderText(/How it sounds/),
      "good game",
    );
    expect((await saved()).replacements).toEqual([
      { old: "gg", new: "good game" },
    ]);

    await user.click(replacements.getByRole("button", { name: "Remove" }));
    expect(replacements.getByText("No replacements yet.")).toBeInTheDocument();
    expect((await saved()).replacements).toEqual([]);
  });

  it("removes the replacement whose button is clicked", async () => {
    const { user } = await setup(
      profileReply((p) => {
        p.tts.replacements = [
          { old: "brb", new: "be right back" },
          { old: "gg", new: "good game" },
        ];
      }),
    );

    const [removeFirst] = screen.getAllByRole("button", { name: "Remove" });
    await user.click(removeFirst);

    expect(screen.getByPlaceholderText(/Word to replace/)).toHaveValue("gg");
    expect((await saved()).replacements).toEqual([
      { old: "gg", new: "good game" },
    ]);
  });

  it.each([
    ["Replacements", "Add replacement"],
    ["Special users", "Add user"],
  ])("keeps the keyboard's place when a row of %s goes", async (title, add) => {
    const { user } = await setup(
      profileReply((p) => {
        p.tts.replacements = [
          { old: "brb", new: "be right back" },
          { old: "gg", new: "good game" },
        ];
        p.tts.user_voices = [
          { handle: "@a", voice: aria },
          { handle: "@b", voice: aria },
        ];
      }),
    );
    const list = section(title);
    const trash = () => list.getAllByTitle("Remove");

    trash()[1].focus();
    await user.keyboard("{Enter}");
    expect(trash()).toHaveLength(1);
    expect(trash()[0]).toHaveFocus();

    // None left: where one is added
    await user.keyboard("{Enter}");
    expect(list.getByRole("button", { name: add })).toHaveFocus();
  });

  it("adds a special user, picks their voice and removes them", async () => {
    const { user } = await setup();
    const users = section("Special users");
    expect(users.getByText("No special users yet.")).toBeInTheDocument();

    await user.click(users.getByRole("button", { name: "Add user" }));
    await user.type(users.getByPlaceholderText("@handle"), "@alice");
    await send(APP_EVENTS_RESPONSE.GET_VOICES, {
      success: true,
      voices: [aria, guy],
      engines: [engine("edge", "Edge")],
    });
    // A new user starts with the page's voice
    await user.click(users.getByRole("button", { name: /en-US-AriaNeural/ }));
    await user.click(
      within(screen.getByRole("dialog")).getByTitle("en-US-GuyNeural"),
    );

    const settings = await saved();
    expect(settings.user_voices).toEqual([{ handle: "@alice", voice: guy }]);
    expect(settings.voice).toEqual(aria);

    await user.click(users.getByRole("button", { name: "Remove" }));
    expect(users.getByText("No special users yet.")).toBeInTheDocument();
    expect((await saved()).user_voices).toEqual([]);
  });

  it("changes the protection limits and the banned words", async () => {
    const { user } = await setup();

    typeAndLeave(field("Cooldown").getByRole("spinbutton"), "8");
    typeAndLeave(field("Max queue length").getByRole("spinbutton"), "3");
    typeAndLeave(field("Max message length").getByRole("spinbutton"), "99");
    const banned = screen.getByPlaceholderText("word1, word2, word3...");
    await user.clear(banned);
    await user.type(banned, "one, two ,, three");
    await user.tab();

    expect((await saved()).protection).toEqual({
      cooldown: 8,
      queue_length: 3,
      comment_length: 99,
      banned: ["one", "two", "three"],
    });
  });

  it("keeps the max comment length a whole number above 0", async () => {
    await setup();

    for (const value of ["0", "2.5"]) {
      typeAndLeave(field("Max message length").getByRole("spinbutton"), value);
    }

    await wait(300);
    expect(sent(APP_EVENTS.UPDATE_TTS_SETTINGS)).toHaveLength(0);
  });

  it("changes who may use TTS", async () => {
    const { user } = await setup();
    const permissions = section("Permissions");
    // Hidden from screen readers until Minimum fan level is on
    const level = permissions.getByRole("spinbutton", { hidden: true });
    expect(level).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "Allow everyone" }));
    await user.click(screen.getByRole("checkbox", { name: "Followers" }));
    await user.click(screen.getByRole("checkbox", { name: "Moderators" }));
    await user.click(
      screen.getByRole("checkbox", { name: "Minimum fan level" }),
    );
    expect(level).toBeEnabled();
    typeAndLeave(level, "10");

    expect(permissions.queryByText("Allow list")).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("checkbox", { name: "Use allow and block lists" }),
    );
    await user.type(field("Allow list").getByRole("textbox"), "alice, bob");
    await user.type(field("Block list").getByRole("textbox"), "troll");
    await user.tab();

    expect((await saved()).permissions).toEqual({
      all: false,
      followers: true,
      superfans: false,
      moderators: true,
      level: { enabled: true, value: 10 },
      list: { enabled: true, white: ["alice", "bob"], black: ["troll"] },
      platforms: {},
    });
  });
});
