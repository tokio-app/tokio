import { MessageKey } from "@/common/i18n";
import { Alert, STUDIO_GAMES, StudioSource } from "@/common/schemas";
import { OverlayApp, PollsBoardView } from "@/common/types";
import { alertName, sourceValue } from "@/common/util";
import {
  Btn,
  EmptyState,
  MediaThumbnail,
  Modal,
  OverlayPreview,
  SearchToggle,
  tabPanel,
  Tabs,
} from "@/components";
import picker from "@/components/MediaPicker/mediapicker.module.css";
import { cx } from "@/helper/cx";
import { usePointed } from "@/hooks";
import { TimerPush } from "@/pages/CountdownTimer/helper";
import { GameArt } from "@/pages/Games/GameArt";
import { useT } from "@/ui/i18n";
import { Fragment, ReactNode, useId, useState } from "react";
import { FiCheck } from "react-icons/fi";
import { Embed } from "./Embed";
import { gameName } from "./helper";
import styles from "./studioeditor.module.css";

type Choice = {
  source: StudioSource;
  name: string;
  // An installed overlay's is its preview
  picture?: ReactNode;
  overlay?: OverlayApp;
};
// A tab's name is the page's that sets up its overlays
type Group = {
  title: MessageKey;
  choices: Choice[];
  // What it says with none, for one that can have none
  empty?: MessageKey;
};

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
 * Picks what an overlay element shows, each with its picture, on a tab named
 * after the page that sets it up. It opens on the tab of the one shown now,
 * and a search looks through them all. A game's overlay is picked whole: its
 * columns are the element's to choose.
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
  // The tab opened, null until one is
  const [opened, setOpened] = useState<string | null>(null);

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
  const groups: Group[] = [
    {
      title: "nav.overlays",
      empty: "overlays.gallery.empty",
      choices: installed.map((overlay) => ({
        source: { type: "installed", id: overlay.id },
        name: overlay.name,
        overlay,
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
      empty: "studio.embed.noAlerts",
      // Its overlay shows only its image or video
      choices: alerts.flatMap((alert, index) =>
        alert.media
          ? [
              {
                source: { type: "alert", id: alert.id, profiles: {} },
                name: alertName(alert.name, index),
                picture: <MediaThumbnail file={alert.media.file} />,
              },
            ]
          : [],
      ),
    },
  ];

  // Whatever column of its game's overlay it shows
  const chosen = sourceValue(
    source?.type === "games" ? { ...source, column: null } : source,
  );
  const holds = ({ title, choices }: Group) =>
    choices.some((choice) => sourceValue(choice.source) === chosen) ||
    // An alert's box, though this profile has no alert in it
    (title === "nav.alerts" && source?.type === "alert");
  const open =
    groups.find((group) => group.title === opened) ??
    groups.find(holds) ??
    groups[0];

  const needle = search.trim().toLowerCase();
  const found = groups.flatMap((group) => {
    const choices = group.choices.filter((choice) =>
      choice.name.toLowerCase().includes(needle),
    );
    return choices.length > 0 ? [{ ...group, choices }] : [];
  });
  // No tab is the search's: it finds in all of them
  const tab = needle ? null : open.title;

  const list = (choices: Choice[], labelledBy?: string) => (
    <ul aria-labelledby={labelledBy} className={styles.sources_list}>
      {choices.map((choice) => {
        const value = sourceValue(choice.source);
        const current = value === chosen;
        return (
          <Tile
            key={value}
            choice={choice}
            current={current}
            onClick={() => (current ? onClose() : onPick(choice.source))}
          />
        );
      })}
    </ul>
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
      <Tabs
        tabs={groups.map(({ title }) => ({ value: title, label: t(title) }))}
        value={tab}
        onChange={(title) => {
          setSearch("");
          setOpened(title);
        }}
        panelId={id}
      />
      <div {...tabPanel(id, tab)} className={styles.sources}>
        {tab ? (
          open.choices.length > 0 ? (
            list(open.choices)
          ) : (
            open.empty && <EmptyState>{t(open.empty)}</EmptyState>
          )
        ) : found.length > 0 ? (
          found.map(({ title, choices }) => (
            <Fragment key={title}>
              <h3 id={`${id}-${title}`} className={styles.sources_title}>
                {t(title)}
              </h3>
              {list(choices, `${id}-${title}`)}
            </Fragment>
          ))
        ) : (
          <EmptyState>{t("overlays.gallery.notFound")}</EmptyState>
        )}
      </div>
    </Modal>
  );
}

type TileProps = { choice: Choice; current: boolean; onClick: () => void };

function Tile({ choice, current, onClick }: TileProps) {
  const [pointed, pointing] = usePointed();
  return (
    <li className={cx(picker.choice, current && picker.chosen)} {...pointing}>
      <div className={styles.source_picture} aria-hidden>
        {choice.overlay ? (
          <OverlayPreview
            overlay={choice.overlay}
            still={!pointed}
            sound={false}
          />
        ) : (
          choice.picture
        )}
      </div>
      {/* It covers the tile: a preview's frame can't be inside a button */}
      <button
        type="button"
        className={cx(picker.file_name, styles.source_name)}
        aria-current={current || undefined}
        title={choice.name}
        onClick={onClick}
      >
        {choice.name}
      </button>
      {current && <FiCheck size={14} className={picker.check} aria-hidden />}
    </li>
  );
}
