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
// The sea of clouds under the peak, the far bank first: each top's center and
// radii
const CLOUDS = [
  {
    y: 112,
    tone: styles.art_dirt,
    tops: [
      [22, 26, 9],
      [58, 20, 13],
      [96, 26, 8],
      [224, 24, 9],
      [262, 22, 14],
      [300, 28, 9],
    ],
  },
  {
    y: 121,
    tone: styles.art_grass,
    tops: [
      [6, 24, 8],
      [42, 22, 12],
      [80, 26, 7],
      [122, 20, 11],
      [156, 24, 7],
      [196, 26, 10],
      [238, 22, 6],
      [280, 24, 11],
      [316, 20, 7],
    ],
  },
];
// The heap of bundles beside the shredder, the other side its mirror image: each
// one's corner
const BUNDLES = [
  [-6, 51],
  [-22, 63],
  [10, 63],
  [-6, 75],
  [26, 75],
  [-22, 87],
  [10, 87],
  [42, 87],
  [-6, 99],
  [26, 99],
  [58, 99],
].flatMap(([x, y]) => [
  [x, y],
  [290 - x, y],
]);
// The strips that come out of the shredder: how long each one is
const STRIPS = [17, 23, 14, 25, 19, 26, 16, 24, 18, 25, 15, 21, 17];
// The bills in the air: each one's place and tilt
const LOOSE = [
  [74, 20, -24],
  [50, 38, 32],
  [92, 34, 12],
  [246, 18, 26],
  [272, 40, -36],
  [226, 32, -10],
];
// A carrot from its shoulders to its tip, and its leaves over it
const CARROT = "M-7 0C-8-6 8-6 7 0C6 11 3 22 0 30C-3 22-6 11-7 0Z";
const LEAVES =
  "M0-3C-1-9-7-11-10-18C-5-17-1-13 0-9C-1-14-1-19 0-25C1-19 1-14 0-9C1-13 5-17 10-18C7-11 1-9 0-3Z";
// The field's rows, the farthest first: each one's ground, size and spacing. The
// two nearest leave room for the carrot that's coming out
const ROWS = [
  [72, 0.3, 14],
  [79, 0.42, 20],
  [89, 0.6, 29],
  [103, 0.85, 42],
  [123, 1.2, 60],
].map(([y, size, gap], row) => ({
  y,
  size,
  tops: Array.from(
    { length: Math.ceil(320 / gap) + 2 },
    (_, i) => (160 % gap) - gap + (row % 2 ? gap / 2 : 0) + i * gap,
  ).filter((x) => row < 3 || Math.abs(x - 160) > 26),
}));
// The carrots in the air: each one's place, size and tilt
const FALLING = [
  [42, 22, 0.55, 24],
  [84, 42, 0.6, -38],
  [112, 14, 0.5, 60],
  [214, 20, 0.55, -20],
  [246, 44, 0.62, 42],
  [286, 18, 0.55, -62],
];
// The vault's stacks of coins, the back row first: each one's middle, foot and
// number of coins
const STACKS = [
  [208, 106, 6],
  [236, 105, 10],
  [264, 104, 13],
  [292, 105, 9],
  [318, 106, 11],
  [222, 119, 3],
  [250, 120, 6],
  [278, 121, 4],
  [306, 120, 7],
];
// The coins flying from them to the machine: each one's place and tilt
const FLYING = [
  [238, 27, -24],
  [210, 16, 38],
  [181, 10, -58],
  [151, 9, 14],
  [122, 14, 66],
  [94, 25, -32],
  [70, 38, 48],
];
// The sea's glints, the farthest first: each one's left end, line and length
const GLINTS = [
  [10, 62, 16],
  [104, 61, 12],
  [190, 63, 10],
  [296, 62, 14],
  [44, 72, 18],
  [272, 74, 22],
  [6, 84, 26],
  [68, 93, 16],
  [262, 90, 20],
  [20, 102, 22],
  [286, 100, 24],
];
// The straw's stripes, by where each starts on its right side, and how far
// each ring of its bend is turned
const STRIPES = [43, 59, 75];
const RINGS = [0, 14.5, 29, 43.5, 58];
// A kraken's arm curling out of the sea, its foot at 0 0, and its suckers
const ARM =
  "M-7 0C-6-12 3-18 2-27C1-33-6-33-6-28C-6-26-3-25-2-27C-2-23-9-22-11-28C-13-36-5-43 3-40C11-37 12-27 9-19C7-13 7-7 9 0Z";
const SUCKERS = [
  [-2, -7],
  [1, -13],
  [4, -19],
  [5.5, -26],
  [4, -33],
];
// A pike's facets from its snout to its tail: the back, the side and the belly,
// then its fins, far back as a pike's
const PIKE = [
  [styles.art_leaves, "M112 47L134 38L146 46Z"],
  [styles.art_grass, "M134 38L152 27L166 38L146 46Z"],
  [styles.art_leaves, "M152 27L178 18L190 31L166 38Z"],
  [styles.art_grass, "M178 18L206 17L216 32L190 31Z"],
  [styles.art_leaves, "M206 17L232 26L238 43L216 32Z"],
  [styles.art_grass, "M232 26L254 44L257 54L238 43Z"],
  [styles.art_moon, "M146 46L166 38L163 51L149 56Z"],
  [styles.art_runner, "M166 38L190 31L184 44L163 51Z"],
  [styles.art_moon, "M190 31L216 32L208 44L184 44Z"],
  [styles.art_runner, "M216 32L238 43L228 53L208 44Z"],
  [styles.art_moon, "M238 43L257 54L251 64L228 53Z"],
  [styles.art_runner, "M117 66L149 56L163 51L146 64L128 69Z"],
  [styles.art_trunk, "M214 19L236 3L250 14L240 32L232 26Z"],
  [styles.art_grass, "M170 49L160 66L184 44Z"],
  [styles.art_trunk, "M224 51L222 68L240 58Z"],
  [styles.art_trunk, "M254 44L286 38L276 55L257 54Z"],
  [styles.art_grass, "M257 54L276 55L280 80L251 64Z"],
];
// The sea it leaps from, in facets too: a grid of points a little off their
// places, each square two triangles that take the shades in turns
const SEA_SHADES = [
  styles.art_dirt,
  styles.art_track,
  styles.art_trunk,
  styles.art_track,
  styles.art_dirt,
];
const seaPoint = (row: number, column: number) => {
  const x =
    column * 40 - (row % 2 ? 20 : 0) + ((row * 7 + column * 11) % 5) * 3;
  const y = 81 + row * 14 + ((row * 5 + column * 7) % 4) * 2;
  return `${x} ${row ? y : 84}`;
};
const SEA = Array.from({ length: 36 }, (_, i) => {
  const [row, column] = [Math.floor(i / 9), i % 9];
  const [a, b] = [seaPoint(row, column), seaPoint(row, column + 1)];
  const [c, d] = [seaPoint(row + 1, column), seaPoint(row + 1, column + 1)];
  return [
    [SEA_SHADES[(row * 3 + column * 2) % 5], `M${a}L${b}L${c}Z`],
    [SEA_SHADES[(row * 2 + column * 3 + 1) % 5], `M${b}L${d}L${c}Z`],
  ];
}).flat();
// The bolts around the vault's door
const BOLTS = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);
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
  // One peak over a sea of clouds, and a rope from the camp on its ledge up to
  // the flag
  peak: () => (
    <>
      <g shapeRendering="auto">
        <path
          className={styles.art_far}
          d="M0 128V92L30 70L52 82L84 56L112 80L214 74L246 48L274 72L296 62L320 80V128Z"
        />
        {/* Its lit side, then the one in the shade */}
        <path
          className={styles.art_trunk}
          d="M188 12L170 32L163 31L142 60L118 62L104 86L88 90L62 128H196L204 92L190 64L200 40Z"
        />
        <path
          className={styles.art_track}
          d="M188 12L200 40L190 64L204 92L196 128H306L284 98L272 94L250 62L238 58L216 28L207 27Z"
        />
        {/* The rope, slack between its pitons */}
        <path
          className={styles.art_rope}
          d="M128 61Q146 58 150 46T166 33T186 14"
        />
      </g>
      <path
        className={styles.art_runner}
        d="M125 56h3v5h-3zM123 59h7v3h-7zM187 2h2v12h-2z"
      />
      <path
        className={styles.art_runner}
        shapeRendering="auto"
        d="M189 2L204 6L189 10Z"
      />
      <path className={styles.art_moon} d="M149 45h3v3h-3zM165 32h3v3h-3z" />
      <g shapeRendering="auto">
        {CLOUDS.map(({ y, tone, tops }) => (
          <g key={y} className={tone}>
            <rect x="0" y={y} width="320" height="40" />
            {tops.map(([cx, rx, ry]) => (
              <ellipse key={cx} cx={cx} cy={y} rx={rx} ry={ry} />
            ))}
          </g>
        ))}
      </g>
    </>
  ),
  // A vault's round door between its stacks of coins and the machine that
  // counts them, up to the million
  onemillioncoins: () => (
    <>
      <path className={styles.art_track} d="M0 100H320V128H0Z" />
      <g shapeRendering="auto">
        <circle className={styles.art_stone} cx="160" cy="62" r="50" />
        <circle className={styles.art_dirt} cx="160" cy="62" r="46" />
        <circle className={styles.art_far} cx="160" cy="62" r="35" />
        {BOLTS.map((turn) => (
          <circle
            key={turn}
            className={styles.art_grass}
            cx={160 + 41 * Math.cos(turn)}
            cy={62 + 41 * Math.sin(turn)}
            r="2.2"
          />
        ))}
        {/* Its wheel */}
        <path
          className={styles.art_lane}
          d="M160 41V83M139 62H181M145 47L175 77M175 47L145 77"
        />
        <circle className={styles.art_lane} cx="160" cy="62" r="15" />
        <circle className={styles.art_leaves} cx="160" cy="62" r="6" />
        {STACKS.map(([x, foot, coins]) => (
          <g key={x}>
            {Array.from({ length: coins }, (_, i) => (
              <path
                key={i}
                className={i % 2 ? styles.art_leaves : styles.art_grass}
                d={`M${x - 13} ${foot - i * 5 - 5}v5a13 4 0 0 0 26 0v-5z`}
              />
            ))}
            <ellipse
              className={styles.art_moon}
              cx={x}
              cy={foot - coins * 5}
              rx="13"
              ry="4"
            />
          </g>
        ))}
        {/* The machine: its body, its hopper and the hopper's mouth */}
        <path className={styles.art_grass} d="M30 72H82V120H30Z" />
        <path className={styles.art_leaves} d="M18 50H94L82 72H30Z" />
        <ellipse className={styles.art_door} cx="56" cy="50" rx="38" ry="6" />
      </g>
      <path className={styles.art_door} d="M38 82h36v12H38zM42 104h28v3H42z" />
      {/* 1000000 */}
      <path
        className={styles.art_runner}
        d="M40 85h1v6h-1zM43 85h3v6h-3zM48 85h3v6h-3zM53 85h3v6h-3zM58 85h3v6h-3zM63 85h3v6h-3zM68 85h3v6h-3z"
      />
      <path
        className={styles.art_door}
        d="M44 86h1v4h-1zM49 86h1v4h-1zM54 86h1v4h-1zM59 86h1v4h-1zM64 86h1v4h-1zM69 86h1v4h-1z"
      />
      <g shapeRendering="auto">
        {FLYING.map(([cx, cy, tilt], i) => (
          <ellipse
            key={cx}
            className={i % 2 ? styles.art_runner : styles.art_moon}
            cx={cx}
            cy={cy}
            rx="7"
            ry="3.4"
            transform={`rotate(${tilt} ${cx} ${cy})`}
          />
        ))}
      </g>
    </>
  ),
  // A shredder with a banknote going in, between two heaps of banded bundles
  shredabillion: () => (
    <>
      <path className={styles.art_track} d="M0 110H320V128H0Z" />
      {BUNDLES.map(([x, y], i) => (
        <g key={`${x} ${y}`}>
          <path
            className={i % 4 < 2 ? styles.art_trunk : styles.art_grass}
            d={`M${x} ${y}h30v11h-30z`}
          />
          <path className={styles.art_moon} d={`M${x + 11} ${y}h8v11h-8z`} />
        </g>
      ))}
      <g shapeRendering="auto">
        {LOOSE.map(([x, y, tilt], i) => (
          <path
            key={x}
            className={i % 2 ? styles.art_leaves : styles.art_moon}
            d={`M${x - 9} ${y - 4.5}h18v9h-18z`}
            transform={`rotate(${tilt} ${x} ${y})`}
          />
        ))}
        {STRIPS.map((length, i) => (
          <path
            key={i}
            className={i % 2 ? styles.art_moon : styles.art_runner}
            d={`M${103 + i * 9} 98h5l${i % 3 ? 2 : -2} ${length}h-5z`}
          />
        ))}
      </g>
      {/* The banknote: its frame, its middle and its corners */}
      <path className={styles.art_moon} d="M124 2H196V52H124Z" />
      <path className={styles.art_door} d="M128 6H192V52H188V10H132V52H128Z" />
      <g shapeRendering="auto">
        <circle className={styles.art_grass} cx="160" cy="29" r="13" />
        <path
          className={styles.art_runner}
          d="M157 21h6v16h-6zM154 23h4v3h-4z"
        />
      </g>
      <path
        className={styles.art_grass}
        d="M136 14h6v6h-6zM178 14h6v6h-6zM136 38h6v6h-6zM178 38h6v6h-6z"
      />
      {/* The shredder: its mouth, its body, and its teeth behind a window */}
      <g shapeRendering="auto">
        <path className={styles.art_leaves} d="M88 48H232L222 60H98Z" />
        <path className={styles.art_grass} d="M98 60H222V98H98Z" />
      </g>
      <path className={styles.art_door} d="M112 66H208V86H112Z" />
      <g shapeRendering="auto">
        <path
          className={styles.art_leaves}
          d={`M112 66${"l4 9l4-9".repeat(12)}z`}
        />
        <path
          className={styles.art_moon}
          d={`M112 86${"l4-9l4 9".repeat(12)}z`}
        />
        <circle className={styles.art_runner} cx="116" cy="92" r="2" />
        <circle className={styles.art_trunk} cx="124" cy="92" r="2" />
      </g>
    </>
  ),
  // Rows of carrots to the horizon, more of them falling, and a big one on its
  // way out of the ground
  quadrillioncarrots: () => (
    <g shapeRendering="auto">
      <path
        className={styles.art_far}
        d="M0 72V60Q60 44 120 58T236 52T320 60V72Z"
      />
      {ROWS.map(({ y, size, tops }, row) => (
        <g key={y}>
          <rect
            className={row % 2 ? styles.art_dirt : styles.art_track}
            x="0"
            y={y}
            width="320"
            height={128 - y}
          />
          {tops.map((x) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${size})`}>
              <path className={styles.art_leaves} d={LEAVES} />
              <path className={styles.art_moon} d="M-6 1C-7-5 7-5 6 1Z" />
            </g>
          ))}
        </g>
      ))}
      {FALLING.map(([x, y, size, tilt], i) => (
        <g
          key={x}
          transform={`translate(${x} ${y}) rotate(${tilt}) scale(${size})`}
        >
          <path className={styles.art_leaves} d={LEAVES} />
          <path
            className={i % 2 ? styles.art_moon : styles.art_runner}
            d={CARROT}
          />
        </g>
      ))}
      <ellipse className={styles.art_door} cx="156" cy="112" rx="24" ry="5.5" />
      <g transform="translate(161 48) rotate(8) scale(1.85)">
        <path className={styles.art_grass} d={LEAVES} transform="rotate(-24)" />
        <path className={styles.art_grass} d={LEAVES} transform="rotate(24)" />
        <path className={styles.art_leaves} d={LEAVES} />
        <path className={styles.art_runner} d={CARROT} />
        <path
          className={styles.art_moon}
          d="M-6.6 4h6v1.2h-6zM1 9h4.6v1.2h-4.6zM-4.6 14h4v1.2h-4zM0 19h2.6v1.2h-2.6z"
        />
      </g>
    </g>
  ),
  // A calm sea under a low sun, one huge straw drinking it down to a hollow,
  // a kraken's arms far out and the beach in front
  drinktheocean: () => (
    <g shapeRendering="auto">
      <circle className={styles.art_moon} cx="250" cy="50" r="17" />
      <path className={styles.art_dirt} d="M0 56H320V128H0Z" />
      {/* The sun on the water */}
      <path
        className={styles.art_grass}
        d="M230 59h40v2h-40zM238 65h26v2h-26zM234 72h14v2h-14zM254 80h12v2h-12z"
      />
      {GLINTS.map(([x, y, length]) => (
        <path
          key={`${x} ${y}`}
          className={styles.art_trunk}
          d={`M${x} ${y}h${length}v1.5h${-length}z`}
        />
      ))}
      {["translate(58 68)", "translate(94 62) scale(-0.62 0.62)"].map(
        (place) => (
          <g key={place} transform={place}>
            <ellipse className={styles.art_grass} rx="17" ry="3" />
            <path className={styles.art_leaves} d={ARM} />
            {SUCKERS.map(([cx, cy]) => (
              <circle
                key={cy}
                className={styles.art_moon}
                cx={cx}
                cy={cy}
                r="1.3"
              />
            ))}
          </g>
        ),
      )}
      {/* The hollow, its rings stepping down to the straw */}
      <ellipse className={styles.art_grass} cx="160" cy="86" rx="72" ry="18" />
      <ellipse
        className={styles.art_track}
        cx="160"
        cy="87"
        rx="66"
        ry="15.5"
      />
      <ellipse className={styles.art_trunk} cx="160" cy="90" rx="47" ry="11" />
      <ellipse className={styles.art_far} cx="160" cy="92" rx="39" ry="8.5" />
      <ellipse className={styles.art_door} cx="160" cy="95" rx="23" ry="5" />
      <path
        className={styles.art_lane}
        d="M104 86C108 97 140 101 172 99M213 90C206 80 176 77 146 79M130 93C138 98 164 99 182 96"
      />
      <g transform="rotate(7 160 96)">
        {/* The straw: its shaft, the end to drink from and the bend between */}
        <path className={styles.art_runner} d="M151 40H169V98H151Z" />
        {STRIPES.map((y) => (
          <path
            key={y}
            className={styles.art_leaves}
            d={`M151 ${y + 7}L169 ${y}v8l-18 7z`}
          />
        ))}
        <g transform="rotate(58 172 40)">
          <path className={styles.art_runner} d="M151 8H169V40H151Z" />
          <path
            className={styles.art_leaves}
            d="M151 16l18-7v8l-18 7zM151 32l18-7v8l-18 7z"
          />
          <ellipse className={styles.art_moon} cx="160" cy="8" rx="9" ry="3" />
          <ellipse
            className={styles.art_door}
            cx="160"
            cy="8"
            rx="6.5"
            ry="1.9"
          />
        </g>
        <path
          className={styles.art_leaves}
          d="M151 40A21 21 0 0 1 160.87 22.19L170.41 37.46A3 3 0 0 0 169 40Z"
        />
        {RINGS.map((turned) => (
          <path
            key={turned}
            className={styles.art_moon}
            d="M149.5 38L170 39.6V40.4L149.5 42Z"
            transform={`rotate(${turned} 172 40)`}
          />
        ))}
      </g>
      {/* The water closing around it */}
      <path
        className={styles.art_door}
        d="M137 95Q160 101 183 95Q180 101 160 101Q140 101 137 95Z"
      />
      <path className={styles.art_rope} d="M141 94Q156 100 174 95" />
      {/* The beach: the foam's edge, the sand and its pebbles */}
      <path
        className={styles.art_moon}
        d="M0 128V108Q48 100 112 110T232 112T320 102V128Z"
      />
      <path
        className={styles.art_grass}
        d="M0 128V111Q48 103 112 113T232 115T320 105V128Z"
      />
      <g className={styles.art_leaves}>
        <circle cx="34" cy="118" r="2.5" />
        <circle cx="46" cy="122" r="1.5" />
        <circle cx="206" cy="122" r="2" />
        <circle cx="286" cy="117" r="3" />
      </g>
    </g>
  ),
  // A pike as long as an island, all in facets, leaps through a lighthouse's
  // beam over the rowing boat whose line it took
  howtofish: () => (
    <g shapeRendering="auto">
      <path className={styles.art_glow} d="M50 19L320-16V74L50 25Z" />
      <path className={styles.art_glow} d="M50 20L320 4V56L50 24Z" />
      {/* The rock, the tower with its stripes, and the lamp */}
      <path
        className={styles.art_track}
        d="M0 84V70L14 60L34 62L60 60L74 72L88 84Z"
      />
      <path className={styles.art_trunk} d="M14 60L34 62L26 84H0V70Z" />
      <path className={styles.art_dirt} d="M60 60L74 72L62 84H26L34 62Z" />
      <path className={styles.art_moon} d="M35 62L39 27H46V62Z" />
      <path className={styles.art_leaves} d="M46 27H53L57 62H46Z" />
      <path
        className={styles.art_grass}
        d="M38 36L37 45H46V36ZM36.2 53L35.2 62H46V53Z"
      />
      <path
        className={styles.art_dirt}
        d="M46 36H54L55 45H46ZM46 53H55.9L57 62H46Z"
      />
      <path
        className={styles.art_leaves}
        d="M36 27L38 24H54L56 27ZM38 15L46 7L54 15Z"
      />
      <path className={styles.art_door} d="M40 15H52V24H40Z" />
      <path className={styles.art_runner} d="M43 17H52V23H43Z" />
      {SEA.map(([shade, facet]) => (
        <path key={facet} className={shade} d={facet} />
      ))}
      {/* The boat, its rod bent to the pike's lip */}
      <path className={styles.art_door} d="M78 80L124 78L118 84H90Z" />
      <path
        className={styles.art_leaves}
        d="M76 80L90 84H118L128 77L120 93L92 94Z"
      />
      <path className={styles.art_grass} d="M76 80L90 84L92 94Z" />
      <path className={styles.art_lane} d="M100 82Q80 44 110 37" />
      <path className={styles.art_rope} d="M110 37L116 49" />
      {PIKE.map(([shade, facet]) => (
        <path key={facet} className={shade} d={facet} />
      ))}
      {/* Its mouth, teeth and eye */}
      <path
        className={styles.art_door}
        d="M112 47L146 46L149 56L117 66L137 55Z"
      />
      <path
        className={styles.art_runner}
        d="M117 47L119.5 51L122 47L125 51.4L128 46.7L131 51.2L134 46.5L136.5 50L139 46.4ZM122 64.4L122.6 60L126 63.2L126.6 58.4L130 62L131 57L134.5 60.6L136 56.2L139 59.2Z"
      />
      <circle className={styles.art_runner} cx="146" cy="38.6" r="3.6" />
      <circle className={styles.art_door} cx="145.2" cy="39.2" r="1.8" />
      {/* What it threw up on its way out of the sea */}
      <path
        className={styles.art_moon}
        d="M284 85L277 74L291 85ZM289 85L293 68L299 85ZM297 85L311 75L306 85Z"
      />
      <path
        className={styles.art_runner}
        d="M296 60L299 57L300 62ZM313 67L317 66L315 70ZM303 68L306 66V70Z"
      />
    </g>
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
