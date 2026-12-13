// The board's own stylesheet, global like on its page, so the preview can't
// drift from what's on stream
import "@/common/polls/overlay.css";
import { createPollsBoard } from "@/common/polls/board";
import { pollsView, samplePollRun } from "@/common/polls/view";
import { PollsBoard } from "@/common/types";
import { usePlatforms } from "@/context/platforms";
import { useLanguage } from "@/ui/i18n";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { TabProps } from "./helper";
import styles from "./polls.module.css";

// The overlay's base size, 4.6vw of its browser source
const BASE = 0.046;

/**
 * The overlay's cards as they show on stream, drawn by the board the
 * overlay page uses, in a box as wide as a vertical stream's source: what
 * runs, else the Poll tab's setup with sample votes, holding still.
 */
export function BoardPreview({
  polls,
  settings,
  gifts,
}: Omit<TabProps, "update">) {
  const language = useLanguage();
  const platforms = usePlatforms();
  const root = useRef<HTMLDivElement>(null);
  const board = useRef<PollsBoard | null>(null);
  const { state } = polls.data;
  const still = !state.poll;

  // Only when something it shows changes, not on every tick of the page
  const view = useMemo(() => {
    const pictures = new Map(gifts.map((gift) => [gift.value, gift.img]));
    return pollsView(
      still
        ? { ...state, poll: samplePollRun(settings.poll, language) }
        : state,
      settings,
      language,
      { giftPicture: (id) => pictures.get(id) ?? "", platforms },
    );
  }, [state, still, settings, language, gifts, platforms]);

  // The base follows the box's width, as the page's follows the source's
  useLayoutEffect(() => {
    const el = root.current!;
    const size = () =>
      el.style.setProperty("--polls-base", `${el.clientWidth * BASE}px`);
    size();
    const observer = new ResizeObserver(size);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const drawn = createPollsBoard(root.current!, { still });
    board.current = drawn;
    return () => {
      drawn.destroy();
      board.current = null;
    };
  }, [still]);

  // After the board's effect, so a new board draws at once
  useEffect(() => {
    board.current?.show(view);
  }, [view]);

  return (
    <div className={styles.preview}>
      <div ref={root} className={styles.board} />
    </div>
  );
}
