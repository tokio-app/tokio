import { useSetting } from "@/hooks/useSetting";
import { rich, useT } from "@/ui/i18n";
import { Link } from "@tanstack/react-router";
import styles from "./serveroffnotice.module.css";

interface Props {
  // The page's text, its <link> going to Settings
  message:
    | "alerts.serverOff"
    | "games.overlay.serverOff"
    | "polls.page.serverOff"
    | "studio.serverOff"
    | "tools.countdown.serverOff"
    | "tools.test.serverOff";
}

/** Says above a page that needs the overlay server that it's off. */
export function ServerOffNotice({ message }: Props) {
  const t = useT();
  // On until the settings say, so it doesn't flash
  const serverEnabled = useSetting((s) => s.server.enabled, true);
  if (serverEnabled) return null;
  return (
    <p className={styles.notice}>
      {rich(t(message), {
        link: (text) => <Link to="/settings">{text}</Link>,
      })}
    </p>
  );
}
