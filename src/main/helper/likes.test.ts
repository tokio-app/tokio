import { describe, expect, it } from "vitest";
import type { LikeEvent } from "@/common/types";
import { countLikes, likesOf } from "./likes";

const user = { username: "Ana", handle: "ana", profilePictures: [] };
const like = (likeCount: number, totalLikes: number): LikeEvent => ({
  user,
  likeCount,
  totalLikes,
});

// What the stats' listener does with each event of a LIVE
const live = (events: LikeEvent[]) => {
  let highest = 0;
  return events.map((event) => {
    countLikes(event, highest);
    highest = Math.max(highest, event.totalLikes);
    return likesOf(event);
  });
};

describe("likes", () => {
  it("adds the likes TikTok shows only in its total", () => {
    // Joined at 5,000 likes: those before aren't this LIVE's to count
    expect(live([like(10, 5000), like(15, 5015), like(5, 5100)])).toEqual([
      10, 15, 85,
    ]);
  });

  it("adds nothing while TikTok shows a lower total, then only the growth", () => {
    expect(
      live([like(10, 1000), like(10, 940), like(10, 950), like(10, 1020)]),
    ).toEqual([10, 0, 0, 20]);
  });

  it("takes the event's own likes when its total says nothing", () => {
    expect(live([like(3, 0), like(4, 0)])).toEqual([3, 4]);
    expect(likesOf(like(7, 100))).toBe(7);
    expect(likesOf(like(-7, 100))).toBe(0);
  });

  it("is null for any other event", () => {
    expect(likesOf({ user })).toBeNull();
    expect(likesOf(undefined)).toBeNull();
  });
});
