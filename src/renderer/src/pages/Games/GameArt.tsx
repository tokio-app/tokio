import { GameId } from "@/common/schemas";
import { JSX } from "react";
import styles from "./games.module.css";

// Our own drawings, in Tokio's ink and paper: no game's logo or screenshot.
// Every game in GAMES needs one.
const ART: Record<GameId, () => JSX.Element> = {
  // Blocky hills under a square moon, a tree on the near one
  minecraft: () => (
    <>
      <rect className={styles.art_moon} x="236" y="20" width="24" height="24" />
      <path
        className={styles.art_far}
        d="M0 128V80H24V72H56V64H88V72H120V56H152V64H184V72H216V60H248V68H280V76H320V128Z"
      />
      <rect className={styles.art_trunk} x="204" y="64" width="8" height="24" />
      <path
        className={styles.art_leaves}
        d="M192 40H200V32H216V40H224V64H192Z"
      />
      <path
        className={styles.art_grass}
        d="M0 128V96H40V88H72V96H112V104H160V92H200V84H232V92H272V100H320V128Z"
      />
      <path
        className={styles.art_dirt}
        d="M0 128V102H40V94H72V102H112V110H160V98H200V90H232V98H272V106H320V128Z"
      />
      <path
        className={styles.art_stone}
        d="M16 112h8v8h-8zM88 118h8v8h-8zM136 116h8v8h-8zM216 104h8v8h-8zM256 114h8v8h-8zM296 110h8v8h-8z"
      />
    </>
  ),
  // A track running to the horizon, blocks in its lanes and a runner on it
  runner: () => (
    <>
      <path className={styles.art_far} d="M0 128V44H320V128Z" />
      <path className={styles.art_stone} d="M40 22h36v6H40zM250 30h28v6h-28z" />
      <path className={styles.art_dirt} d="M44 28h28v4H44zM254 36h20v4h-20z" />
      <path
        className={styles.art_track}
        shapeRendering="auto"
        d="M148 44H172L280 128H40Z"
      />
      <path
        className={styles.art_lane}
        shapeRendering="auto"
        d="M156 44L120 128M164 44L200 128"
        strokeDasharray="6 6"
      />
      {/* Each block's top, then its face */}
      <path
        className={styles.art_grass}
        d="M86 80h42v4H86zM178 60h24v3h-24zM153 48h14v2h-14z"
      />
      <path
        className={styles.art_dirt}
        d="M86 84h42v16H86zM178 63h24v7h-24zM153 50h14v4h-14z"
      />
      <path
        className={styles.art_runner}
        d="M153 72h14v14h-14zM150 88h20v20h-20zM143 90h6v14h-6zM171 92h6v12h-6zM152 109h6v14h-6zM162 109h6v10h-6z"
      />
    </>
  ),
};

// A game's card art, which fills its top. Decorative: the card names it.
export function GameArt({ game }: { game: GameId }) {
  const Art = ART[game];
  return (
    <div className={styles.art} aria-hidden>
      <svg
        viewBox="0 0 320 128"
        preserveAspectRatio="xMidYMax slice"
        shapeRendering="crispEdges"
      >
        <Art />
      </svg>
    </div>
  );
}
