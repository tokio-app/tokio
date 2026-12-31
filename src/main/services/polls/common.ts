import type { ViewerRole } from "@/common/schemas";
import type { PollsViewer, UserData } from "@/common/types";
import { platformOf } from "@/common/util";
import { randomInt } from "node:crypto";

export { viewerKey } from "@/helper/chat";

/** A viewer as giveaways and the wheel show them. */
export const pollsViewer = (user: UserData): PollsViewer => ({
  name: user.username || user.handle,
  picture: user.profilePictures[0] ?? "",
  platform: platformOf(user),
});

/** Anyone while `roles` is empty, else a viewer with one of them. */
export const hasRole = (user: UserData, roles: ViewerRole[]) =>
  roles.length === 0 || roles.some((role) => user[role]);

/**
 * A message as votes and commands read it: full-width characters ("２",
 * "！join") as their usual ones (NFKC), and none that never show, which
 * Twitch chat apps add to the same message sent twice.
 */
export const plainText = (content: string) =>
  content
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .trim();

/** A message that's the keyword alone, in any case. */
export const isKeyword = (content: string, keyword: string | null) => {
  const wanted = plainText(keyword ?? "").toLowerCase();
  return wanted !== "" && plainText(content).toLowerCase() === wanted;
};

/**
 * `count` different items, in random order, picked fairly with node:crypto
 * (a partial Fisher–Yates on a copy).
 */
export function sample<T>(items: readonly T[], count: number): T[] {
  const pool = [...items];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const j = randomInt(i, pool.length);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

/** An index picked by its weight: 2 is twice as likely as 1. */
export function weighted(weights: readonly number[]): number {
  // randomInt takes whole numbers: millionths of a chance, so one set
  // outside the page's 0.01 still wins as often as its wedge shows
  const scaled = weights.map((weight) => Math.max(1, Math.round(weight * 1e6)));
  let pick = randomInt(scaled.reduce((sum, weight) => sum + weight, 0));
  for (const [at, weight] of scaled.entries()) {
    if (pick < weight) return at;
    pick -= weight;
  }
  return scaled.length - 1;
}
