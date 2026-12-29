import { MessageKey } from "@/common/i18n";
import { MinecraftEdition } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  GamesData,
  MINECRAFT_EDITION_NAMES,
} from "@/common/types";
import { MINECRAFT_MOD_DOCS_URL } from "@/common/util";
import { BackButton, CopyField, Section, Toggle } from "@/components";
import { useIpcListener, useIpcRequest, useSlowMotion } from "@/hooks";
import { rich, useLanguage, useT } from "@/ui/i18n";
import { ReactNode, useState } from "react";
import styles from "../games.module.css";
import { connectCommand, EDITIONS, statusText } from "../helper";
import { StatusLine } from "../StatusLine";
import { ModInstallRow, useModInstall } from "./ModInstallRow";

// Each edition's way in, side by side until a game connects
const SETUP: Record<MinecraftEdition, MessageKey[]> = {
  bedrock: [
    "games.minecraft.bedrock.websockets",
    "games.minecraft.bedrock.world",
    "games.minecraft.paste",
  ],
  java: [
    "games.minecraft.java.install",
    "games.minecraft.java.world",
    "games.minecraft.paste",
  ],
};

// Java's install step links to the mod's docs
const docsLink = (text: ReactNode) => (
  <a
    className={styles.link}
    href={MINECRAFT_MOD_DOCS_URL}
    target="_blank"
    rel="noreferrer"
  >
    {text}
  </a>
);

type Props = {
  // Null until main first answers: the header shows, so the page can go back
  games: GamesData | null;
  onToggle: (enabled: boolean) => void;
};

export function MinecraftSection({ games, onToggle }: Props) {
  const t = useT();
  return (
    <Section
      icon={<BackButton to="/games" title={t("games.back")} />}
      title="Minecraft"
      description={t("games.minecraft.description")}
    >
      {games && <MinecraftPanel games={games} onToggle={onToggle} />}
    </Section>
  );
}

function MinecraftPanel({ games, onToggle }: Props & { games: GamesData }) {
  const t = useT();
  const language = useLanguage();
  const { settings } = games;
  const status = games.status.minecraft;
  const { state } = status;
  // This PC's addresses, null until main answers. Tokio listens on all of
  // them, so one command works from this PC and from another device.
  const [addresses, setAddresses] = useState<string[] | null>(null);
  const hosts = addresses?.length ? addresses : ["localhost"];
  // Java Edition's Tokio mod, which Tokio installs in the mods folder
  const install = useModInstall("minecraft");
  // Twice a second, as often as the caret changes
  const blinking = useSlowMotion(500);

  useIpcRequest(APP_EVENTS.GET_NETWORK_ADDRESSES);
  useIpcListener(APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES, (res) => {
    if (res) setAddresses(res.addresses);
  });

  return (
    <div className={styles.panel}>
      <div className={styles.status_row}>
        <Toggle
          aria-label={t("games.minecraft.listen")}
          checked={settings.minecraft.enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <StatusLine
          text={statusText(status, language)}
          live={state === "connected"}
          error={state === "error"}
        />
        {install && <ModInstallRow install={install} name="Minecraft" />}
      </div>

      {state !== "connected" && (
        <div className={styles.setup}>
          {EDITIONS.map(({ value: edition, label }) => (
            <div key={edition} className={styles.edition}>
              <h3 className={styles.edition_name}>
                {MINECRAFT_EDITION_NAMES[edition]}
              </h3>
              <ol className={styles.setup_steps}>
                {SETUP[edition].map((step, i) => (
                  <li key={i}>
                    <span>{rich(t(step), { link: docsLink })}</span>
                  </li>
                ))}
              </ol>
              {addresses && (
                <div className={styles.commands}>
                  {hosts.map((host, i) => (
                    <CopyField
                      key={host}
                      code
                      value={connectCommand(host, edition)}
                      title={t("games.minecraft.copyCommand", {
                        edition: label,
                      })}
                      display={
                        <>
                          {connectCommand(host, edition)}
                          {i === 0 && state === "waiting" && (
                            <span
                              ref={blinking}
                              className={styles.caret}
                              aria-hidden
                            />
                          )}
                        </>
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
