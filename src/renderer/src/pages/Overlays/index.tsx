import { OverlayConfig, picksGift } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CustomGift,
  OverlayApp,
} from "@/common/types";
import { mergeGifts } from "@/common/util";
import { OverlayModal, Page, RemoveOverlayModal } from "@/components";
import { PlatformsContext } from "@/context/platforms";
import { useIpcListener, useIpcRequest, useProfilePlatforms } from "@/hooks";
import { useMemo, useRef, useState } from "react";
import { postToOverlay, postToPreviews } from "./helper";
import { GallerySection } from "./sections/GallerySection";

export function Overlays() {
  const [overlays, setOverlays] = useState<OverlayApp[]>([]);
  const [gifts, setGifts] = useState<CustomGift[]>([]);
  // The ones TikTok's list doesn't have, such as one it dropped
  const [customGifts, setCustomGifts] = useState<CustomGift[]>([]);
  // Overlay being customized, and its config once loaded
  const [configId, setConfigId] = useState<string | null>(null);
  const [config, setConfig] = useState<OverlayConfig | null>(null);
  const [saving, setSaving] = useState(false);
  // The tests asked for, in order, and whether the settings sent them
  const tests = useRef<{ id: string; fromSettings: boolean }[]>([]);
  // Overlay waiting for the user to confirm its removal
  const [removing, setRemoving] = useState<OverlayApp | null>(null);
  const editing = overlays.find((overlay) => overlay.id === configId);
  // For the cards' note on where an overlay works
  const platforms = useProfilePlatforms();
  // TikTok's, and of the others those the open settings pick
  const settingsGifts = useMemo(() => {
    const picked = customGifts.filter((g) => config && picksGift(config, g));
    return mergeGifts(gifts, picked);
  }, [gifts, customGifts, config]);

  const closeModal = () => {
    setConfigId(null);
    setConfig(null);
    setSaving(false);
  };

  useIpcRequest(APP_EVENTS.GET_OVERLAYS);
  useIpcRequest(APP_EVENTS.GET_GIFTS);
  useIpcRequest(APP_EVENTS.GET_CUSTOM_GIFTS);

  useIpcListener(APP_EVENTS_RESPONSE.GET_OVERLAYS, (res) => {
    // Failed imports and removals also send the current list
    if (res?.data) setOverlays(res.data);
  });

  useIpcListener(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, (res) => {
    // A late reply for an overlay that's no longer being customized
    if (!res || res.id !== configId) return;
    if (res.success) setConfig(res.data!);
    // Main has already reported the failure.
    else closeModal();
  });

  useIpcListener(APP_EVENTS_RESPONSE.GET_GIFTS, (res) => {
    if (res) setGifts(res.data);
  });

  useIpcListener(APP_EVENTS_RESPONSE.CUSTOM_GIFTS, (res) => {
    if (res) setCustomGifts(res.data);
  });

  useIpcListener(APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG, (res) => {
    if (!res) return;
    // Main sends the saved settings to the live overlays.
    if (res.success) {
      postToPreviews(res.id, { type: "tokio:config", data: res.data! });
    }
    // A late reply still updates its overlay, but not the settings open now,
    // and MCP's saves reach this page too: only its own closes the settings.
    if (res.id !== configId || !saving) return;
    setSaving(false);
    if (res.success) closeModal();
  });

  const test = (id: string, fromSettings: boolean) => {
    tests.current.push({ id, fromSettings });
    window.api.emit(APP_EVENTS.TEST_OVERLAY, { id });
  };

  // Tests from the settings stay in the previews, which show the unsaved
  // settings, so they never reach the stream, even once the settings close.
  useIpcListener(APP_EVENTS_RESPONSE.TEST_OVERLAY, (res) => {
    if (!res) return;
    const index = tests.current.findIndex((t) => t.id === res.id);
    const [sent] = index < 0 ? [] : tests.current.splice(index, 1);
    const post = sent && !sent.fromSettings ? postToOverlay : postToPreviews;
    for (const payload of res.payloads) post(res.id, payload);
  });

  return (
    <>
      {removing && (
        <RemoveOverlayModal item={removing} onClose={() => setRemoving(null)} />
      )}

      {editing && (
        <OverlayModal
          overlay={editing}
          gifts={settingsGifts}
          config={config}
          saving={saving}
          onRequestClose={closeModal}
          onTest={() => test(editing.id, true)}
          onSave={(saved) => {
            setSaving(true);
            window.api.emit(APP_EVENTS.SAVE_OVERLAY_CONFIG, {
              config: saved,
              id: editing.id,
            });
          }}
        />
      )}

      <Page width="wide">
        <PlatformsContext value={platforms}>
          <GallerySection
            overlays={overlays}
            onTest={(id) => test(id, false)}
            onCustomize={(id) => {
              window.api.emit(APP_EVENTS.GET_OVERLAY_CONFIG, { id });
              setConfigId(id);
            }}
            onRemove={setRemoving}
          />
        </PlatformsContext>
      </Page>
    </>
  );
}
