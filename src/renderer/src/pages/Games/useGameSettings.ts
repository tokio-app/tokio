import { Profile } from "@/common/schemas";
import { APP_EVENTS_RESPONSE } from "@/common/types";
import { useEditableSettings, useIpcListener } from "@/hooks";
import { useTriggerChoices } from "@/pages/Alerts/useTriggerChoices";

/**
 * The active profile's games as a page edits them, with the gifts and emotes
 * their triggers name. A picture deleted from the library leaves the actions
 * shown, as main took it off every profile's: the next save mustn't bring it
 * back.
 */
export function useGameSettings(
  onLoad?: (profile: Profile, switched: boolean) => void,
) {
  const { giftChoices, emoteChoices, emotes, setEmotes } = useTriggerChoices();
  const { settings, update } = useEditableSettings(
    "games",
    (profile, switched) => {
      setEmotes(profile.emotes);
      onLoad?.(profile, switched);
    },
  );

  useIpcListener(APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED, (res) => {
    if (!res) return;
    update((s) => {
      for (const action of s.actions) {
        if (action.overlay.image?.file === res.file)
          action.overlay.image = null;
      }
    });
  });

  return { settings, update, giftChoices, emoteChoices, emotes };
}
