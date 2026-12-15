import { APP_EVENTS_RESPONSE } from "@/common/types";
import { settingsReply } from "@test/fixtures";
import { send } from "@test/ipc";
import { renderWithProviders } from "@test/render";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ServerOffNotice } from ".";

const server = (enabled: boolean) =>
  send(
    APP_EVENTS_RESPONSE.GET_SETTINGS,
    settingsReply((store) => {
      store.settings.server.enabled = enabled;
    }),
  );

describe("ServerOffNotice", () => {
  it("says the server is off, with a link to Settings", async () => {
    renderWithProviders(<ServerOffNotice message="studio.serverOff" />);

    await server(false);

    const notice = screen.getByText(/^The overlay server is off\./);
    expect(
      within(notice).getByRole("link", { name: "Settings" }),
    ).toHaveAttribute("href", "/settings");
  });

  it("shows nothing while the server is on, or until the settings come", async () => {
    renderWithProviders(<ServerOffNotice message="studio.serverOff" />);
    const notice = () => screen.queryByText(/The overlay server is off/);
    expect(notice()).not.toBeInTheDocument();

    await server(true);

    expect(notice()).not.toBeInTheDocument();
  });
});
