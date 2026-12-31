import {
  STUDIO_ANIMATIONS,
  STUDIO_ENTRANCES,
  STUDIO_LOOPS,
} from "@/common/schemas/studio";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXIT_MS } from "./stage";

const SRC = join(__dirname, "../..");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");

// What's written twice, in files that can't import each other
describe("overlay.css", () => {
  const css = read("common/studio/overlay.css");
  // How long the class plays its own keyframes, null without either
  const seconds = (name: string) =>
    css.includes(`@keyframes ${name} {`)
      ? (new RegExp(`\\.${name} \\{[^}]*animation:\\s+${name} ([\\d.]+)s`).exec(
          css,
        )?.[1] ?? null)
      : null;

  it.each([
    ...STUDIO_ENTRANCES.map((name) => `studio-enter-${name}`),
    ...STUDIO_ANIMATIONS.map((name) => `studio-play-${name}`),
    ...STUDIO_LOOPS.map((name) => `studio-loop-${name}`),
  ])("plays %s", (name) => {
    expect(seconds(name)).not.toBeNull();
  });

  it.each(STUDIO_ENTRANCES)("plays the exit %s for EXIT_MS", (name) => {
    expect(seconds(`studio-exit-${name}`)).toBe(String(EXIT_MS / 1000));
  });
});

describe("the editor's previews", () => {
  // The share of the width and of the height their text takes, in %
  const shares = (file: string, size: RegExp) =>
    size.exec(read(file))?.slice(1).map(Number);
  const inEditor = (name: string) =>
    shares(
      "renderer/src/pages/StudioEditor/Embed.tsx",
      new RegExp(
        `${name} = [^;]*width \\* 0?(\\.\\d+), height \\* 0?(\\.\\d+)`,
      ),
    )?.map((share) => Math.round(share * 100));

  it.each([
    ["clockSize", "timer.html", /--size: calc\(min\((\d+)vw, (\d+)vh\)/],
    ["gamesSize", "games.html", /--games-size: min\((\d+)vw, (\d+)vh\)/],
  ])("%s is %s's text size", (name, page, size) => {
    const onStream = shares(`main/services/server/${page}`, size);
    expect(onStream).toHaveLength(2);
    expect(inEditor(name)).toEqual(onStream);
  });
});
