import { MessageKey } from "@/common/i18n";
import { ModGame } from "@/common/schemas";
import { GamesData } from "@/common/types";
import { MOD_DOCS_URLS } from "@/common/util";
import { BackButton, Section, Toggle } from "@/components";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { ReactNode } from "react";
import styles from "../games.module.css";
import { modStatusText } from "../helper";
import { StatusLine } from "../StatusLine";
import { ModInstallRow, useModInstall } from "./ModInstallRow";

// The way in, until the game connects: the first links to the website's
// install guide, kept as the way by hand where Tokio installs the mod
const SETUP: MessageKey[] = ["games.mod.install", "games.mod.start"];
const SETUP_WITH_INSTALL: MessageKey[] = [
  "games.mod.installStep",
  "games.mod.start",
];

type Props = {
  game: ModGame;
  // Null until main first answers: the header shows, so the page can go back
  games: GamesData | null;
  onToggle: (enabled: boolean) => void;
};

/**
 * A game Tokio drives through its Tokio mod: Tokio listens for it while on,
 * and the game joins by itself.
 */
export function ModSection({ game, games, onToggle }: Props) {
  const t = useT();
  return (
    <Section
      icon={<BackButton to="/games" title={t("games.back")} />}
      title={t(`mods.games.${game}.name`)}
      description={t("games.mod.description")}
    >
      {games && <ModPanel game={game} games={games} onToggle={onToggle} />}
    </Section>
  );
}

function ModPanel({ game, games, onToggle }: Props & { games: GamesData }) {
  const t = useT();
  const language = useLanguage();
  const status = games.status[game];
  const name = t(`mods.games.${game}.name`);
  const install = useModInstall(game);
  const canInstall = !!install && install.state !== "unsupported";
  const link = (text: ReactNode) => (
    <a
      className={styles.link}
      href={MOD_DOCS_URLS[game]}
      target="_blank"
      rel="noreferrer"
    >
      {text}
    </a>
  );

  return (
    <div className={styles.panel}>
      <div className={styles.status_row}>
        <Toggle
          aria-label={t("games.mod.listen", { game: name })}
          checked={games.settings[game].enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <StatusLine
          text={modStatusText(status, game, language)}
          live={status.state === "connected"}
          error={status.state === "error"}
        />
      </div>

      {install && <ModInstallRow install={install} name={name} />}

      {status.state !== "connected" && (
        <div className={styles.setup}>
          <ol className={styles.setup_steps}>
            {(canInstall ? SETUP_WITH_INSTALL : SETUP).map((step) => (
              <li key={step}>
                <span>{rich(t(step, { game: name }), { link })}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
