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

// The way in, until the game connects: the first two link to the website's
// install guide
const SETUP: MessageKey[] = [
  "games.mod.bepinex",
  "games.mod.install",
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

      {status.state !== "connected" && (
        <div className={styles.setup}>
          <ol className={styles.setup_steps}>
            {SETUP.map((step) => (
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
