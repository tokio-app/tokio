import { MessageKey } from "@/common/i18n";
import { Alert, STUDIO_GAMES, StudioSource } from "@/common/schemas";
import { OverlayApp, PollsBoardView } from "@/common/types";
import { alertName } from "@/common/util";
import {
  Btn,
  EmptyState,
  MediaThumbnail,
  Modal,
  OverlayPreview,
  SearchToggle,
} from "@/components";
import picker from "@/components/MediaPicker/mediapicker.module.css";
import { cx } from "@/helper/cx";
import { TimerPush } from "@/pages/CountdownTimer/helper";
import { GameArt } from "@/pages/Games/GameArt";
import { useT } from "@/ui/i18n";
import { Fragment, ReactNode, useId, useState } from "react";
import { FiCheck } from "react-icons/fi";
import { Embed } from "./Embed";
import { gameName, sourceValue } from "./helper";
import styles from "./studioeditor.module.css";

type Choice = { source: StudioSource; name: string; picture: ReactNode };

type Props = {
  // What the element shows now, null for a new one
  source: StudioSource | null;
  installed: OverlayApp[];
  alerts: Alert[];
  // The countdown and the polls overlay, as the canvas previews them
  timer: TimerPush | null;
  polls: PollsBoardView | null;
  onPick: (source: StudioSource) => void;
  onClose: () => void;
};

/**
 * Picks what an overlay element shows, each with its picture, under the name
 * of the page that sets it up. A game's overlay is picked whole: its columns
 * are the element's to choose.
 */
export function OverlayPicker({
  source,
  installed,
  alerts,
  timer,
  polls,
  onPick,
  onClose,
}: Props) {
  const t = useT();
  const id = useId();
  const [search, setSearch] = useState("");

  // As the canvas shows it, which only the countdown and polls need
  const drawn = (shown: StudioSource) => (
    <Embed
      element={{ source: shown, src: "", label: "" }}
      installed={installed}
      timer={timer}
      games={null}
      polls={polls}
    />
  );
  const groups: { title: MessageKey; choices: Choice[] }[] = [
    {
      title: "nav.overlays",
      choices: installed.map((overlay) => ({
        source: { type: "installed", id: overlay.id },
        name: overlay.name,
        picture: <OverlayPreview overlay={overlay} />,
      })),
    },
    {
      title: "nav.games",
      choices: STUDIO_GAMES.map((game) => ({
        source: { type: "games", game, column: null },
        name: t(gameName(game)),
        picture: <GameArt game={game} />,
      })),
    },
    {
      title: "nav.tools",
      choices: [
        {
          source: { type: "timer" },
          name: t("tools.countdown.title"),
          picture: drawn({ type: "timer" }),
        },
        {
          source: { type: "polls" },
          name: t("studio.embed.polls"),
          picture: drawn({ type: "polls" }),
        },
      ],
    },
    {
      title: "nav.alerts",
      // Its overlay shows only its image or video
      choices: alerts.flatMap((alert, index) =>
        alert.media
          ? [
              {
                source: { type: "alert", id: alert.id },
                name: alertName(alert.name, index),
                picture: <MediaThumbnail file={alert.media.file} />,
              },
            ]
          : [],
      ),
    },
  ];

  const needle = search.trim().toLowerCase();
  const shown = groups.flatMap(({ title, choices }) => {
    const found = choices.filter((c) => c.name.toLowerCase().includes(needle));
    return found.length > 0 ? [{ title, choices: found }] : [];
  });
  // Whatever column of its game's overlay it shows
  const chosen = sourceValue(
    source?.type === "games" ? { ...source, column: null } : source,
  );

  return (
    <Modal
      title={t("studio.fields.pickOverlay")}
      maxWidth="840px"
      onClose={onClose}
      actions={
        <SearchToggle
          placeholder={t("overlays.gallery.search")}
          value={search}
          onChange={setSearch}
        />
      }
      footer={<Btn onClick={onClose}>{t("common.cancel")}</Btn>}
    >
      <div className={styles.sources}>
        {shown.length === 0 && (
          <EmptyState>{t("overlays.gallery.notFound")}</EmptyState>
        )}
        {shown.map(({ title, choices }) => (
          <Fragment key={title}>
            <h3 id={`${id}-${title}`} className={styles.sources_title}>
              {t(title)}
            </h3>
            <ul
              aria-labelledby={`${id}-${title}`}
              className={styles.sources_list}
            >
              {choices.map((choice) => {
                const value = sourceValue(choice.source);
                const current = value === chosen;
                return (
                  <li
                    key={value}
                    className={cx(picker.choice, current && picker.chosen)}
                  >
                    <div className={styles.source_picture} aria-hidden>
                      {choice.picture}
                    </div>
                    {/* It covers the tile: a preview's frame can't be inside
                        a button */}
                    <button
                      type="button"
                      className={cx(picker.file_name, styles.source_name)}
                      aria-current={current || undefined}
                      title={choice.name}
                      onClick={() =>
                        current ? onClose() : onPick(choice.source)
                      }
                    >
                      {choice.name}
                    </button>
                    {current && (
                      <FiCheck size={14} className={picker.check} aria-hidden />
                    )}
                  </li>
                );
              })}
            </ul>
          </Fragment>
        ))}
      </div>
    </Modal>
  );
}
