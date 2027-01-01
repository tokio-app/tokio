import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { typeAndLeave } from "@test/dom";
import { profileReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { section } from "@test/queries";
import { renderWithProviders } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Music } from ".";

const loaded = profileReply((p) => {
  p.music.provider = { name: "Spotify", key: "client-id", block_ads: false };
  p.music.controls.play = { enabled: false, command: "!song" };
  p.music.protection = {
    cooldown: 4,
    queue_length: 15,
    one_per_viewer: false,
    limit_controls: true,
  };
  p.music.permissions.all = false;
  p.music.permissions.followers = true;
});

const youtube = profileReply();

// The field under a label: the label and its control share a div
const field = (label: string) =>
  within(screen.getByText(label).closest("div")!);

const tab = (name: string) => screen.getByRole("tab", { name });
const clientId = () =>
  screen.getByPlaceholderText("Enter your Spotify Client ID...");
const connectButton = () => screen.getByRole("button", { name: "Connect" });
const blockAds = () => screen.getByRole("checkbox", { name: "Block ads" });
const adsDialog = () =>
  screen.queryByRole("dialog", { name: "Block YouTube's ads?" });

async function setup(reply = loaded) {
  const app = renderWithProviders(<Music />, {
    user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
  });
  await send(APP_EVENTS_RESPONSE.GET_PROFILE, reply);
  return app;
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

// The settings saved once the changes settle
async function saved() {
  await wait(300);
  return sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS).at(-1)!.settings;
}

const musicConnected = (success = true) =>
  send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, { success });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Music", () => {
  it("asks main for the profile and whether music is connected", () => {
    renderWithProviders(<Music />);

    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);
    expect(sent(APP_EVENTS.IS_MUSIC_CONNECTED)).toHaveLength(1);
  });

  it("fills in the loaded settings", async () => {
    await setup();

    expect(tab("Spotify")).toHaveAttribute("aria-selected", "true");
    expect(tab("YouTube")).toHaveAttribute("aria-selected", "false");
    expect(clientId()).toHaveValue("client-id");
    expect(screen.getByText("Disconnected")).toBeInTheDocument();

    expect(screen.getByRole("checkbox", { name: "Play" })).not.toBeChecked();
    expect(screen.getByPlaceholderText("!play")).toHaveValue("!song");
    expect(screen.getByPlaceholderText("!play")).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Next" })).toBeChecked();
    // Each command's field is named by its control
    expect(screen.getByRole("textbox", { name: "Previous" })).toHaveValue(
      "!last",
    );
    expect(screen.getByPlaceholderText("!next")).toHaveValue("!next");
    expect(screen.getByPlaceholderText("!next")).toBeEnabled();

    expect(screen.getByRole("checkbox", { name: "Followers" })).toBeChecked();
    expect(field("Cooldown").getByRole("spinbutton")).toHaveValue(4);
    expect(field("Max queue length").getByRole("spinbutton")).toHaveValue(15);
  });

  it("switches the provider with the tabs", async () => {
    const { user } = await setup(youtube);
    expect(tab("YouTube")).toHaveAttribute("aria-selected", "true");

    await user.click(tab("Spotify"));

    expect(tab("Spotify")).toHaveAttribute("aria-selected", "true");
    expect((await saved()).provider).toEqual({
      name: "Spotify",
      key: "",
      block_ads: false,
    });

    await user.click(tab("YouTube"));
    expect(tab("YouTube")).toHaveAttribute("aria-selected", "true");
  });

  it("needs a Spotify Client ID to connect to Spotify", async () => {
    const { user } = await setup(youtube);
    expect(connectButton()).toBeEnabled();

    await user.click(tab("Spotify"));
    expect(screen.getByText("Spotify Client ID")).toBeInTheDocument();
    expect(connectButton()).toBeDisabled();

    await user.type(clientId(), "my-client");
    expect(connectButton()).toBeEnabled();
    expect((await saved()).provider).toEqual({
      name: "Spotify",
      key: "my-client",
      block_ads: false,
    });
  });

  // Only CSS hides it while YouTube is selected
  it("keeps the hidden Client ID out of the keyboard's reach", async () => {
    const { user } = await setup(youtube);
    const connect = connectButton();

    const reached: Element[] = [];
    while (document.activeElement !== connect && reached.length < 50) {
      await user.tab();
      reached.push(document.activeElement!);
    }

    expect(reached).toContain(connect);
    expect(reached).not.toContain(clientId());
  });

  describe("Block ads", () => {
    it("asks first, warning that it breaks YouTube's terms", async () => {
      const { user } = await setup(youtube);

      await user.click(blockAds());

      const dialog = adsDialog()!;
      expect(dialog).toHaveAccessibleDescription(
        "YouTube says blocking its ads breaks its Terms of Service, and it may stop playing videos for you.",
      );
      expect(blockAds()).not.toBeChecked();

      await user.click(
        within(dialog).getByRole("button", { name: "Block ads" }),
      );

      expect(adsDialog()).toBeNull();
      expect(blockAds()).toBeChecked();
      expect((await saved()).provider.block_ads).toBe(true);
    });

    it("stays off when the warning is canceled", async () => {
      const { user } = await setup(youtube);

      await user.click(blockAds());
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(adsDialog()).toBeNull();
      expect(blockAds()).not.toBeChecked();
      await wait(300);
      expect(sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS)).toEqual([]);
    });

    it("turns off without asking, and connects with it", async () => {
      const { user } = await setup(
        profileReply((p) => {
          p.music.provider.block_ads = true;
        }),
      );
      expect(blockAds()).toBeChecked();
      await user.click(connectButton());
      expect(sent(APP_EVENTS.CONNECT_MUSIC)).toEqual([
        { name: "YouTube", key: "", block_ads: true },
      ]);
      await musicConnected(false);

      await user.click(blockAds());

      expect(adsDialog()).toBeNull();
      expect(blockAds()).not.toBeChecked();
      expect((await saved()).provider.block_ads).toBe(false);
    });

    it("is locked while connected", async () => {
      await setup(youtube);

      await musicConnected();

      expect(blockAds()).toBeDisabled();
    });

    // Only CSS hides it while Spotify is selected
    it("is out of the keyboard's reach under Spotify", async () => {
      const { user } = await setup();
      const connect = connectButton();

      const reached: Element[] = [];
      while (document.activeElement !== connect && reached.length < 50) {
        await user.tab();
        reached.push(document.activeElement!);
      }

      expect(reached).toContain(connect);
      const box = screen.getByRole("checkbox", {
        name: "Block ads",
        hidden: true,
      });
      expect(reached).not.toContain(box);
    });
  });

  it("connects with the provider shown, loading until main answers", async () => {
    const { user } = await setup(youtube);
    const connect = connectButton();
    await user.click(tab("Spotify"));
    await user.type(clientId(), "my-client");

    await user.click(connect);

    expect(sent(APP_EVENTS.CONNECT_MUSIC)).toEqual([
      { name: "Spotify", key: "my-client", block_ads: false },
    ]);
    expect(connect).toHaveAttribute("aria-busy", "true");

    await musicConnected();

    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(clientId()).toBeDisabled();
    expect(connect).toHaveTextContent("Disconnect");
    expect(connect).not.toHaveAttribute("aria-busy");
  });

  // A profile switch leaves the music session on
  it("shows the player that's connected, not the profile's", async () => {
    const { user } = await setup(youtube);
    await send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, {
      success: true,
      provider: "Spotify",
    });

    expect(tab("Spotify")).toHaveAttribute("aria-selected", "true");
    // With no Client ID on this profile
    const disconnect = screen.getByRole("button", { name: "Disconnect" });
    expect(disconnect).toBeEnabled();
    await user.click(disconnect);
    await musicConnected(false);

    expect(tab("YouTube")).toHaveAttribute("aria-selected", "true");
    expect(sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS)).toEqual([]);
  });

  it("stops loading when the connection fails", async () => {
    const { user } = await setup();
    const connect = connectButton();

    await user.click(connect);
    await musicConnected(false);

    expect(screen.getByText("Disconnected")).toBeInTheDocument();
    expect(connect).toHaveTextContent("Connect");
    expect(connect).not.toHaveAttribute("aria-busy");
  });

  it("disconnects while connected", async () => {
    const { user } = await setup();
    await musicConnected();
    const disconnect = screen.getByRole("button", { name: "Disconnect" });

    await user.click(disconnect);

    expect(sent(APP_EVENTS.DISCONNECT_MUSIC)).toHaveLength(1);
    expect(sent(APP_EVENTS.CONNECT_MUSIC)).toEqual([]);
    expect(disconnect).toHaveAttribute("aria-busy", "true");

    await musicConnected(false);

    expect(screen.getByText("Disconnected")).toBeInTheDocument();
    expect(clientId()).toBeEnabled();
    expect(disconnect).toHaveTextContent("Connect");
  });

  it("turns a control's command on and off, and edits it", async () => {
    const { user } = await setup();
    const play = screen.getByPlaceholderText("!play");

    await user.click(screen.getByRole("checkbox", { name: "Play" }));
    expect(play).toBeEnabled();
    await user.clear(play);
    await user.type(play, "!sr");

    await user.click(screen.getByRole("checkbox", { name: "Revoke" }));
    expect(screen.getByPlaceholderText("!revoke")).toBeDisabled();

    expect((await saved()).controls).toEqual({
      play: { enabled: true, command: "!sr" },
      next: { enabled: true, command: "!next" },
      last: { enabled: true, command: "!last" },
      revoke: { enabled: false, command: "!revoke" },
    });
  });

  // Neither the old command nor the new one would work meanwhile
  it("saves a command once it's left, never half of it", async () => {
    const { user } = await setup();
    const next = screen.getByPlaceholderText("!next");

    await user.clear(next);
    for (const key of "!skip") {
      await user.type(next, key);
      await wait(300);
    }
    expect(sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS)).toEqual([]);

    await user.tab();
    expect((await saved()).controls.next).toEqual({
      enabled: true,
      command: "!skip",
    });
  });

  it("changes who may request songs and the limits", async () => {
    const { user } = await setup();
    expect(screen.getByText("Who can use song requests.")).toBeInTheDocument();
    expect(
      screen.getByText("Limits that keep chat from flooding song requests."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Super Fans" }));
    typeAndLeave(field("Cooldown").getByRole("spinbutton"), "10");
    typeAndLeave(field("Max queue length").getByRole("spinbutton"), "2");

    const settings = await saved();
    expect(settings.permissions.superfans).toBe(true);
    expect(settings.protection).toEqual({
      cooldown: 10,
      queue_length: 2,
      one_per_viewer: false,
      limit_controls: true,
    });
    expect(
      section("Protection").queryByText("Max message length"),
    ).not.toBeInTheDocument();
  });

  it("saves the one request per viewer protection", async () => {
    const { user } = await setup();
    const check = screen.getByRole("checkbox", {
      name: "One request per viewer",
    });
    expect(check).not.toBeChecked();
    // Its rule shows under it, not only on hover
    expect(check).toHaveAccessibleDescription(
      "Until their song plays. Songs already playing or waiting aren't added twice.",
    );
    expect(check).not.toHaveAttribute("title");

    await user.click(check);

    expect(check).toBeChecked();
    expect((await saved()).protection.one_per_viewer).toBe(true);
  });

  it("saves the limit on Next, Previous and Revoke", async () => {
    const { user } = await setup();
    const check = screen.getByRole("checkbox", {
      name: "Limit Next, Previous and Revoke",
    });
    expect(check).toBeChecked();
    expect(check).toHaveAccessibleDescription(
      "Only you and your moderators can use them. Viewers can still skip or revoke their own songs.",
    );

    await user.click(check);

    expect(check).not.toBeChecked();
    expect((await saved()).protection.limit_controls).toBe(false);
  });

  it("saves a change 300ms later", async () => {
    const { user } = await setup();

    await user.click(screen.getByRole("checkbox", { name: "Previous" }));
    await wait(299);
    expect(sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS)).toEqual([]);

    await wait(1);
    expect(sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS)).toEqual([
      {
        file: loaded.file,
        settings: {
          ...loaded.profile.music,
          controls: {
            ...loaded.profile.music.controls,
            last: { enabled: false, command: "!last" },
          },
        },
      },
    ]);
  });
});
