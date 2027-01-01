import { createPollsBoard } from "@/common/polls/board";
import "@/common/polls/overlay.css";
import { AlertMedia, Profile } from "@/common/schemas";
import {
  GameOverlayRow,
  OverlayApp,
  PollsBoard,
  PollsBoardView,
} from "@/common/types";
import { gameLook, getMediaPreviewURL, mediaKind } from "@/common/util";
import { Iframe } from "@/components";
import { useVideoURL } from "@/components/MediaPicker";
import { releaseOnUnmount } from "@/helper/media";
import { TimerPush } from "@/pages/CountdownTimer/helper";
import { TimerPreview } from "@/pages/CountdownTimer/sections/TimerPreview";
import { OverlayPreview } from "@/pages/Games/sections/OverlayPreview";
import { useT } from "@/ui/i18n";
import {
  ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from "react";
import { embedRows } from "./helper";
import styles from "./studioeditor.module.css";
import { EmbedView } from "./StudioStage";

// An embedded alert's media while a Test shows it; key starts it over
export type AlertTest = { media: AlertMedia; key: number };

// How long before its box's Exit ends the media goes, more than it can start
// after the box
const GONE_MS = 50;

/**
 * An embedded alert's image or video while a Test shows it, as its overlay
 * page does (alert.html): a video plays its cut, at its volume while Canvas
 * sound is on, and stops at the cut's end or once it has played its
 * duration; an image, or a video that doesn't play, leaves after the
 * duration. A box that `exits` with it is drawn again after its Exit, so
 * either is gone by then.
 */
function AlertMediaPreview({
  media,
  sound,
  exits,
  onEnd,
}: {
  media: AlertMedia;
  sound: boolean;
  exits: boolean;
  onEnd: () => void;
}) {
  const { file, start, end, duration, volume } = media;
  const video = mediaKind(file) === "video";
  const videoURL = useVideoURL(file);
  const player = useRef<HTMLVideoElement | null>(null);
  const ended = useEffectEvent(onEnd);

  useEffect(() => {
    const timer = setTimeout(
      () => {
        if (exits || !player.current || player.current.paused) ended();
      },
      duration * 1000 - (exits ? GONE_MS : 0),
    );
    return () => clearTimeout(timer);
  }, [duration, exits]);

  useEffect(() => {
    if (player.current) player.current.volume = volume / 100;
  }, [volume]);

  if (!video) {
    return (
      <img
        className={styles.alert_media}
        src={getMediaPreviewURL(file)}
        alt=""
      />
    );
  }
  const stop = Math.min(end ?? Infinity, start + duration);
  return (
    <video
      ref={(el) => {
        player.current = el;
        if (el) el.volume = volume / 100;
        return releaseOnUnmount(el);
      }}
      className={styles.alert_media}
      src={start > 0 ? `${videoURL}#t=${start}` : videoURL}
      autoPlay
      muted={!sound}
      onTimeUpdate={(e) => {
        if (stop - e.currentTarget.currentTime <= 0.02) ended();
      }}
      onEnded={() => ended()}
      onError={() => ended()}
    />
  );
}

// The px of the timer's clock and of a game's overlay's text on a browser
// source this size, as their pages set them (--size, --games-size)
const clockSize = (width: number, height: number) =>
  Math.min(width * 0.26, height * 0.46);
const gamesSize = (width: number, height: number) =>
  Math.min(width * 0.08, height * 0.3);

/**
 * Scales its content, centered, to the size its page shows it at on a browser
 * source as big as the box: `size` for the text `of` finds, smaller when it
 * wouldn't fit. Close to the stream, not exact.
 */
function FitBox({
  of,
  size,
  children,
}: {
  of: string;
  size: (width: number, height: number) => number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = box.current!;
    const inner = content.current!;
    const fit = () => {
      const { offsetWidth: width, offsetHeight: height } = inner;
      const text = inner.querySelector(of);
      if (!width || !height || !text) return;
      const { clientWidth, clientHeight } = outer;
      // Its pages keep the same margin
      const scale = Math.min(
        size(clientWidth, clientHeight) /
          parseFloat(getComputedStyle(text).fontSize),
        (clientWidth * 0.94) / width,
        (clientHeight * 0.94) / height,
      );
      // Not --fit, which a game's overlay's own text follows
      inner.style.setProperty("--box-fit", String(scale));
    };
    fit();
    // The transform doesn't change the sizes read, so this can't loop
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [of, size]);

  return (
    <div ref={box} className={styles.fit}>
      <div ref={content} className={styles.fit_content}>
        {children}
      </div>
    </div>
  );
}

/**
 * The polls overlay's real board, sized from the box's width as the page is
 * from the browser source's, so it shows as on stream. Its time holds still.
 */
function PollsPreview({ view }: { view: PollsBoardView }) {
  const root = useRef<HTMLDivElement>(null);
  const board = useRef<PollsBoard | null>(null);

  useLayoutEffect(() => {
    board.current = createPollsBoard(root.current!, { still: true });
    return () => board.current?.destroy();
  }, []);

  useLayoutEffect(() => {
    board.current?.show(view);
  }, [view]);

  return (
    <div className={styles.polls}>
      <div ref={root} className={styles.polls_board} />
    </div>
  );
}

/**
 * A web page, live, heard only while Canvas sound is on. Chromium mutes only
 * whole pages, so it's a <webview>, a page of its own, in which main opens
 * the frame it has on stream, muted (hostWebPages).
 */
function WebPagePreview({ url, sound }: { url: string; sound: boolean }) {
  const page = useRef<
    HTMLElement & { setAudioMuted: (muted: boolean) => void }
  >(null);

  useEffect(() => {
    const view = page.current!;
    const follow = () => {
      try {
        view.setAudioMuted(!sound);
      } catch {
        // It throws until its page is there, whose dom-ready comes back here
      }
    };
    follow();
    view.addEventListener("dom-ready", follow);
    return () => view.removeEventListener("dom-ready", follow);
  }, [sound]);

  return (
    <webview
      ref={page}
      className={styles.web_page}
      src={url}
      tabIndex={-1}
      aria-hidden
    />
  );
}

// A quiet box for what the editor can't draw
function Placeholder({ title, text }: { title?: string; text: string }) {
  return (
    <div className={styles.placeholder}>
      {title && <span className={styles.placeholder_title}>{title}</span>}
      <span>{text}</span>
    </div>
  );
}

type Props = {
  element: Pick<EmbedView, "source" | "src" | "label"> &
    Partial<Pick<EmbedView, "when">>;
  installed: OverlayApp[];
  timer: TimerPush | null;
  // The active profile's games, for each one's look, and every game's rows
  games: { settings: Profile["games"]; rows: GameOverlayRow[] } | null;
  // The polls overlay with its tab's poll and sample votes
  polls?: PollsBoardView | null;
  // An alert's box in a profile that has no alert for it
  noAlert?: boolean;
  // The action of a game's overlay a Test lit last; a new object each time
  run?: { id: string } | null;
  // An embedded alert's media while a Test shows it, and Canvas sound, which
  // a web page and an installed overlay follow too
  test?: AlertTest | null;
  sound?: boolean;
  onTestEnd?: (key: number) => void;
  // An installed overlay plays its first seconds, then stands still
  still?: boolean;
};

/**
 * An embed as the editor shows it: an installed overlay from disk with its
 * own sample data, the timer's and a game's previews scaled to the box, the
 * polls board as on stream, an alert's name, since its overlay shows
 * media only while it plays, or its media while a Test shows it, and a web
 * page live.
 */
export function Embed({
  element,
  installed,
  timer,
  games,
  polls = null,
  noAlert = false,
  run = null,
  test = null,
  sound = false,
  onTestEnd,
  still,
}: Props) {
  const t = useT();
  const { source } = element;
  let content: ReactNode;
  if (!source) {
    content = <Placeholder text={t("studio.embed.none")} />;
  } else if (source.type === "installed") {
    const app = element.src && installed.find((o) => o.id === source.id);
    // Named, so the overlay shows its own samples instead of trying a socket
    content = app ? (
      <Iframe
        source={app.path}
        name={app.id}
        transparent
        still={still}
        sound={sound}
      />
    ) : (
      <Placeholder text={t("studio.embed.removed")} />
    );
  } else if (source.type === "alert") {
    content = test ? (
      <AlertMediaPreview
        key={test.key}
        media={test.media}
        sound={sound}
        exits={element.when === "event"}
        onEnd={() => onTestEnd?.(test.key)}
      />
    ) : (
      <Placeholder
        title={element.label}
        text={t(noAlert ? "studio.embed.pickAlert" : "studio.embed.alertPlays")}
      />
    );
  } else if (source.type === "url") {
    content = !element.src ? (
      <Placeholder text={t("studio.embed.webNone")} />
    ) : (
      // Another URL, another page: main frames it only as the page opens
      <WebPagePreview key={element.src} url={element.src} sound={sound} />
    );
  } else if (source.type === "polls") {
    content = polls && <PollsPreview view={polls} />;
  } else if (source.type === "timer") {
    content = timer && (
      <FitBox of="[role=timer]" size={clockSize}>
        <TimerPreview timer={timer} settings={timer.data.settings} bare />
      </FitBox>
    );
  } else if (games) {
    let look = gameLook(games.settings, source.game);
    let rows = embedRows(games.rows, source);
    if (source.column !== null) {
      // Its page shows only that column's rows, as its only column
      look = { ...look, columns: 1 };
      rows = rows.map((row) => ({ ...row, column: 1 }));
    }
    content =
      rows.length === 0 ? (
        <Placeholder
          title={element.label}
          text={t("studio.embed.gamesEmpty")}
        />
      ) : (
        <FitBox of=".games" size={gamesSize}>
          <OverlayPreview look={look} rows={rows} run={run} />
        </FitBox>
      );
  }
  return (
    <div className={styles.embed} aria-hidden>
      {content}
    </div>
  );
}
