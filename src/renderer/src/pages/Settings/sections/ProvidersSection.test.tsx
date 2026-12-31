import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import {
  EULER_PRICING_URL,
  EULER_SIGNUP_URL,
  EULER_STREAM_URL,
} from "@/common/util";
import { settingsReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderWithProviders } from "@test/render";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Settings } from "..";

const withKey = (key: string) =>
  settingsReply((s) => {
    s.settings.activeConnProvider.key = key;
  });

const providers = () =>
  within(
    screen.getByRole("heading", { name: "TikTok LIVE" }).closest("section")!,
  );
const keyInput = () => screen.getByPlaceholderText("Your API key...");

// The section's visibility is up to the page, so it's tested through it
async function setup(reply = withKey("euler-key")) {
  const app = renderWithProviders(<Settings />);
  await send(APP_EVENTS_RESPONSE.GET_SETTINGS, reply);
  return app;
}

describe("ProvidersSection", () => {
  it("asks for the Euler Stream API key", async () => {
    await setup(settingsReply());

    expect(providers().getByText("Euler Stream API key")).toBeInTheDocument();
    expect(keyInput()).toHaveValue("");
  });

  it("comes first, since connecting needs the key", async () => {
    await setup(settingsReply());

    expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent(
      "TikTok LIVE",
    );
  });

  it("credits Euler Stream and links its site, signup and plans", async () => {
    await setup(settingsReply());

    expect(
      providers()
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([EULER_STREAM_URL, EULER_SIGNUP_URL, EULER_PRICING_URL]);
  });

  it("shows the saved key", async () => {
    await setup();

    expect(keyInput()).toHaveValue("euler-key");
  });

  it("saves the key as it's typed, with no Save button", async () => {
    const { user } = await setup();

    await user.clear(keyInput());
    await user.type(keyInput(), "new-key");

    await waitFor(() =>
      expect(sent(APP_EVENTS.SET_PROVIDER).at(-1)).toEqual({
        name: "Default",
        key: "new-key",
        type: "connector",
      }),
    );
    expect(
      providers().queryByRole("button", { name: "Save" }),
    ).not.toBeInTheDocument();
  });

  it("starts over from the key main saved", async () => {
    const { user } = await setup();
    await user.type(keyInput(), "-typed");

    await send(APP_EVENTS_RESPONSE.GET_SETTINGS, withKey("saved-key"));

    expect(keyInput()).toHaveValue("saved-key");
  });
});
