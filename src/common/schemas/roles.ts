// The flags a viewer has in UserData. Its own file, so polls.ts can take it
// without importing profile.ts, which imports polls.ts.
export const VIEWER_ROLES = [
  "follower",
  "moderator",
  "superfan",
  "vip",
] as const;
