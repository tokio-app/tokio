import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { mediaFile, profileReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderWithProviders } from "@test/render";
import { act, render, screen } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  ClearHistoryModal,
  ClearWinnersModal,
  DeleteLiveModal,
  DeletePictureModal,
  DeleteStudioOverlayModal,
} from ".";
import { DeleteActionModal, DeleteAlertModal, useFocusAfterDelete } from ".";

describe("DeleteStudioOverlayModal", () => {
  const item = { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", name: "Main" };

  it("says what deleting an overlay does, and asks main to", async () => {
    const onClose = vi.fn();
    const { user } = renderWithProviders(
      <DeleteStudioOverlayModal item={item} onClose={onClose} />,
    );

    expect(
      screen.getByRole("dialog", { name: "Delete overlay?" }),
    ).toHaveTextContent(
      "Main and its elements will be deleted. Streaming apps using its URL will stop showing it.",
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));

    expect(sent(APP_EVENTS.REMOVE_STUDIO_OVERLAY)).toEqual([{ id: item.id }]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("deletes nothing when canceled", async () => {
    const { user } = renderWithProviders(
      <DeleteStudioOverlayModal item={item} onClose={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(sent(APP_EVENTS.REMOVE_STUDIO_OVERLAY)).toEqual([]);
  });
});

describe("DeleteLiveModal", () => {
  it("names the LIVE by when it started, and asks main to delete it", async () => {
    const startedAt = new Date(2026, 9, 31, 20, 14).getTime();
    const onClose = vi.fn();
    const { user } = renderWithProviders(
      <DeleteLiveModal item={{ startedAt }} onClose={onClose} />,
    );

    expect(
      screen.getByRole("dialog", { name: "Delete LIVE?" }),
    ).toHaveTextContent(
      /The LIVE from Saturday, October 31, 2026 at 8:14\sPM will be deleted, and its gifts will no longer count in All time\./,
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));

    expect(sent(APP_EVENTS.DELETE_LIVE)).toEqual([{ startedAt }]);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ClearHistoryModal", () => {
  it("asks main to clear the history", async () => {
    const onClose = vi.fn();
    const { user } = renderWithProviders(
      <ClearHistoryModal onClose={onClose} />,
    );

    expect(
      screen.getByRole("dialog", { name: "Clear history?" }),
    ).toHaveTextContent("A LIVE you're connected to keeps counting.");
    await user.click(screen.getByRole("button", { name: "Clear history" }));

    expect(sent(APP_EVENTS.CLEAR_LIVES)).toEqual([undefined]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("clears nothing when canceled", async () => {
    const { user } = renderWithProviders(
      <ClearHistoryModal onClose={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(sent(APP_EVENTS.CLEAR_LIVES)).toEqual([]);
  });

  // Confirming would clear the profile switched to, not the one it opened for
  it.each([
    ["ClearHistoryModal", ClearHistoryModal],
    ["ClearWinnersModal", ClearWinnersModal],
  ])("%s closes when the profile switches", async (_, Dialog) => {
    const onClose = vi.fn();
    renderWithProviders(<Dialog onClose={onClose} />);

    await send(APP_EVENTS_RESPONSE.GET_PROFILE, { success: false });
    expect(onClose).not.toHaveBeenCalled();
    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply(undefined, "b.json"),
    );

    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("DeletePictureModal", () => {
  it("says what deleting a Minecraft picture does, and asks main to", async () => {
    const onClose = vi.fn();
    const { user } = renderWithProviders(
      <DeletePictureModal item={mediaFile("TNT")} onClose={onClose} />,
    );

    expect(
      screen.getByRole("dialog", { name: "Delete picture?" }),
    ).toHaveTextContent(
      '"TNT" will be deleted from your computer and from every game action that shows it, in all your profiles.',
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));

    expect(sent(APP_EVENTS.REMOVE_MINECRAFT_PICTURE)).toEqual([
      { file: "tnt.png" },
    ]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("deletes nothing when canceled", async () => {
    const onClose = vi.fn();
    const { user } = renderWithProviders(
      <DeletePictureModal item={mediaFile("TNT")} onClose={onClose} />,
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(sent(APP_EVENTS.REMOVE_MINECRAFT_PICTURE)).toEqual([]);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("DeleteAlertModal", () => {
  it("names the alert, and deletes it only once confirmed", async () => {
    const onDelete = vi.fn();
    const onClose = vi.fn();
    const { user } = renderWithProviders(
      <DeleteAlertModal
        item={{ name: "Rose" }}
        onClose={onClose}
        onDelete={onDelete}
      />,
    );

    expect(
      screen.getByRole("dialog", { name: "Delete alert?" }),
    ).toHaveTextContent('"Rose" will be deleted from this profile.');
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("DeleteActionModal", () => {
  it("names the action, and deletes it once confirmed", async () => {
    const onDelete = vi.fn();
    const { user } = renderWithProviders(
      <DeleteActionModal
        item={{ name: "Rose: Zombie" }}
        onClose={vi.fn()}
        onDelete={onDelete}
      />,
    );

    expect(
      screen.getByRole("dialog", { name: "Delete action?" }),
    ).toHaveTextContent(
      '"Rose: Zombie" and its steps will be deleted from this profile.',
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledOnce();
  });
});

describe("useFocusAfterDelete", () => {
  // Like Modal's cleanup: with the focus lost, as a deleted row's button
  // leaves it in Chromium, it moves it to the page
  function Dialog() {
    useEffect(
      () => () => {
        const active = document.activeElement;
        if (!active || active === document.body || !active.isConnected) {
          document.querySelector<HTMLElement>("main")?.focus();
        }
      },
      [],
    );
    return null;
  }

  function List() {
    const [ids, setIds] = useState(["a", "b", "c"]);
    const [open, setOpen] = useState(true);
    const list = useRef<HTMLDivElement>(null);
    const fallback = useRef<HTMLButtonElement>(null);
    const deleted = useFocusAfterDelete(ids, list, fallback);
    return (
      <main tabIndex={-1}>
        <button ref={fallback}>Add</button>
        <div ref={list}>
          {ids.map((id, at) => (
            <div key={id}>
              <button
                onClick={() => {
                  deleted(id, at);
                  setIds((all) => all.filter((other) => other !== id));
                  setOpen(false);
                }}
              >
                {`Delete ${id}`}
              </button>
            </div>
          ))}
        </div>
        {open && <Dialog />}
      </main>
    );
  }

  it("focuses the row in the deleted one's place before a closing dialog moves the focus", () => {
    render(<List />);
    const trash = screen.getByRole("button", { name: "Delete b" });
    trash.focus();

    act(() => trash.click());

    expect(screen.getByRole("button", { name: "Delete c" })).toHaveFocus();
  });
});
