import { MessageKey } from "@/common/i18n";
import { ModGame } from "@/common/schemas";
import { GamesData, ModInstall } from "@/common/types";
import { MOD_DOCS_URLS } from "@/common/util";
import { BackButton, Section, Toggle } from "@/components";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { ReactNode } from "react";
import styles from "../games.module.css";
import { modStatusText } from "../helper";
import { StatusLine } from "../StatusLine";
import { ModInstallRow, useModInstall } from "./ModInstallRow";

// The way in by hand, where Tokio can't install the mod
const SETUP: MessageKey[] = ["games.mod.install", "games.mod.start"];

// What to do next to connect the game, none when the row's button says it all
const nextStep = (
  { state, installed, latest }: ModInstall,
  enabled: boolean,
): MessageKey | null => {
  if (installed) return enabled ? "games.mod.start" : "games.mod.turnOn";
  if (state === "folder") return "games.mod.addFolder";
  if (!latest) return "games.mod.addOffline";
  return state === "install" ? "games.mod.add" : null;
};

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
  const { enabled } = games.settings[game];
  const canInstall = !!install && install.state !== "unsupported";
  const next = canInstall ? nextStep(install, enabled) : null;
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
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <StatusLine
          text={modStatusText(status, game, language)}
          live={status.state === "connected"}
          error={status.state === "error"}
        />
        {install && <ModInstallRow install={install} name={name} />}
        {next && status.state !== "connected" && (
          <p className={styles.join}>
            {rich(t(next, { game: name }), { link })}
          </p>
        )}
      </div>

      {install !== null && !canInstall && status.state !== "connected" && (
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
