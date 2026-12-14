import type { ViewerRole } from "@/common/schemas";
import type { PollsViewer, UserData } from "@/common/types";
import { platformOf } from "@/common/util";
import { randomInt } from "node:crypto";

// Handles repeat across platforms, ids don't (other platforms' are prefixed),
// as the countdown keys its chat cooldowns
export const viewerKey = (user: UserData) =>
  user.userId || `${user.platform ?? "tiktok"}:${user.handle || user.username}`;

/** A viewer as giveaways and the wheel show them. */
export const pollsViewer = (user: UserData): PollsViewer => ({
  name: user.username || user.handle,
  picture: user.profilePictures[0] ?? "",
  platform: platformOf(user),
});

/** Anyone while `roles` is empty, else a viewer with one of them. */
export const hasRole = (user: UserData, roles: ViewerRole[]) =>
  roles.length === 0 || roles.some((role) => user[role]);

/** A message that's the keyword alone, in any case. */
export const isKeyword = (content: string, keyword: string | null) =>
  !!keyword && content.trim().toLowerCase() === keyword.toLowerCase();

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
  // randomInt takes whole numbers: thousandths of a chance
  const scaled = weights.map((weight) =>
    Math.max(1, Math.round(weight * 1000)),
  );
  let pick = randomInt(scaled.reduce((sum, weight) => sum + weight, 0));
  for (const [at, weight] of scaled.entries()) {
    if (pick < weight) return at;
    pick -= weight;
  }
  return scaled.length - 1;
}
