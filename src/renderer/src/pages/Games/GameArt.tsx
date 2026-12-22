import { GameId } from "@/common/schemas";
import { JSX } from "react";
import styles from "./games.module.css";

// The pit's balls, row by row from the back, in three shades
const BALLS = [
  [142, 151, 160, 169, 178].map((cx) => [cx, 86]),
  [124, 133, 142, 151, 160, 169, 178, 187, 196].map((cx) => [cx, 93]),
  [116, 124, 132, 140, 148, 156, 164, 172, 180, 188, 196, 204].map((cx) => [
    cx,
    99,
  ]),
].flat();
// The yard's heap from its top, then the ones still falling on it
const HEAP = [
  ...[1, 3, 5, 8, 11, 14].flatMap((count, row) =>
    Array.from({ length: count }, (_, i) => [
      160 + (i - (count - 1) / 2) * 9,
      67 + row * 8,
    ]),
  ),
  ...[
    [118, 14],
    [150, 30],
    [171, 10],
    [186, 40],
    [205, 22],
    [134, 46],
  ],
];
const BALL_SHADES = [styles.art_grass, styles.art_leaves, styles.art_moon];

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
  // An empty room under one ceiling light, a ball pit beneath it, and eyes
  // in the dark doorway at the back
  playrooms: () => (
    <>
      <g shapeRendering="auto">
        {/* The side walls, then the floor, in perspective */}
        <path
          className={styles.art_far}
          d="M0 0L80 28V92L0 128ZM320 0L240 28V92L320 128Z"
        />
        <path className={styles.art_track} d="M80 92H240L320 128H0Z" />
      </g>
      <rect
        className={styles.art_stone}
        x="80"
        y="28"
        width="160"
        height="64"
      />
      <rect className={styles.art_door} x="206" y="50" width="20" height="42" />
      <path className={styles.art_runner} d="M211 62h2v2h-2zM218 62h2v2h-2z" />
      <rect className={styles.art_moon} x="140" y="8" width="40" height="4" />
      <path
        className={styles.art_glow}
        shapeRendering="auto"
        d="M140 12H180L212 116H108Z"
      />
      <g shapeRendering="auto">
        {BALLS.map(([cx, cy], i) => (
          <circle
            key={i}
            className={BALL_SHADES[i % BALL_SHADES.length]}
            cx={cx}
            cy={cy}
            r="5"
          />
        ))}
      </g>
      {/* The pit's front, its rim lit from above */}
      <rect
        className={styles.art_dirt}
        x="108"
        y="100"
        width="104"
        height="16"
      />
      <rect
        className={styles.art_grass}
        x="108"
        y="100"
        width="104"
        height="2"
      />
    </>
  ),
  // A golf yard: balls falling on their heap, the cart waiting on one side and
  // a hole's flag on the other
  ballpicker: () => (
    <>
      <g shapeRendering="auto">
        <path
          className={styles.art_far}
          d="M0 128V78Q50 58 104 76T206 70T320 64V128Z"
        />
        <path className={styles.art_track} d="M0 128V98Q160 84 320 98V128Z" />
      </g>
      {/* The flag, its hole at its foot */}
      <ellipse
        className={styles.art_door}
        shapeRendering="auto"
        cx="263"
        cy="108"
        rx="8"
        ry="2.5"
      />
      <rect className={styles.art_moon} x="262" y="46" width="2" height="62" />
      <path
        className={styles.art_leaves}
        shapeRendering="auto"
        d="M264 46L288 54L264 62Z"
      />
      {/* The cart: roof, posts, body and seat, wheels */}
      <path
        className={styles.art_leaves}
        d="M40 62h44v4H40zM44 66h2v22h-2zM76 66h2v22h-2z"
      />
      <path className={styles.art_grass} d="M36 88h54v14H36zM50 78h6v10h-6z" />
      <g className={styles.art_moon} shapeRendering="auto">
        <circle cx="47" cy="104" r="6" />
        <circle cx="79" cy="104" r="6" />
      </g>
      <g shapeRendering="auto">
        {HEAP.map(([cx, cy], i) => (
          <circle
            key={i}
            className={BALL_SHADES[(i * 2 + (i % 5)) % BALL_SHADES.length]}
            cx={cx}
            cy={cy}
            r="4.5"
          />
        ))}
      </g>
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
