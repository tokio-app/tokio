import type { AppEvents, LikeEvent, TokioEventMap } from "@/common/types";

// What each Like event added to its LIVE's likes
const added = new WeakMap<LikeEvent, number>();

/**
 * Notes what a Like event adds to its LIVE's likes. `highest` is the most the
 * total has shown this LIVE, 0 before the first. On a busy LIVE TikTok sends
 * only some of the likes, and the rest show in the total alone, so an event
 * adds what the total grew by, not the likes it names. TikTok sometimes
 * lowers the total for a while: nothing is added until it passes the highest.
 */
export const countLikes = (like: LikeEvent, highest: number) => {
  // The first of a LIVE: the total also has the likes from before Tokio
  // connected
  const likes = highest > 0 ? like.totalLikes - highest : like.likeCount;
  added.set(like, Math.max(0, likes));
};

/** The likes a Like event adds, every viewer's, null for any other event. */
export const likesOf = (payload: TokioEventMap[AppEvents]) =>
  typeof payload === "object" && payload !== null && "likeCount" in payload
    ? (added.get(payload) ?? Math.max(0, payload.likeCount))
    : null;
