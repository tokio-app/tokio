import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { defaultProfile } from "@/common/util";
import { dropHeld } from "@/components/Elements/useHeld";
import { useRef, useState } from "react";
import { useIpcListener } from "./useIpcListener";
import { useIpcRequest } from "./useIpcRequest";

/**
 * The active profile's platforms, from one GET_PROFILE when the page mounts
 * and again on each profile switch. For a page's top level, never a
 * component: the reply drops a page's unsaved autosave.
 */
export function useProfilePlatforms() {
  const [platforms, setPlatforms] = useState(defaultProfile.platforms);
  // File of the profile last loaded: a reply also comes for a resync
  const shown = useRef<string | null>(null);

  useIpcRequest(APP_EVENTS.GET_PROFILE);
  useIpcListener(APP_EVENTS_RESPONSE.GET_PROFILE, (res) => {
    if (!res?.success || !res.profile) return;
    setPlatforms(res.profile.platforms);
    const file = res.file ?? null;
    if (file !== shown.current) dropHeld();
    shown.current = file;
  });

  return platforms;
}
