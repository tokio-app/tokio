import { APP_EVENTS } from "@/common/types";
import { useSetting } from "@/hooks/useSetting";
import { rich, useT } from "@/ui/i18n";
import { useState } from "react";
import styles from "../ServerOffNotice/serveroffnotice.module.css";

/**
 * Says that Home's Alerts switch is off, so a LIVE plays none while Test
 * does, with a button that turns it on.
 */
export function AlertsOffNotice() {
  const t = useT();
  const on = useSetting((s) => s.activeFeatures.alerts, true);
  // Main doesn't send the settings again for a switch
  const [turnedOn, setTurnedOn] = useState(false);
  if (on || turnedOn) return null;
  return (
    <p className={styles.notice}>
      {rich(t("alerts.off"), {
        button: (text) => (
          <button
            type="button"
            className={styles.action}
            onClick={() => {
              window.api.emit(APP_EVENTS.ACTIVE_FEATURES, { alerts: true });
              setTurnedOn(true);
            }}
          >
            {text}
          </button>
        ),
      })}
    </p>
  );
}
