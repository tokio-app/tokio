---
paths:
  - "src/main/services/live/**"
  - "src/main/services/rates/**"
  - "src/main/helper/amount.ts"
  - "src/main/helper/beat.ts"
  - "src/common/types/live.ts"
  - "src/renderer/src/pages/Home/**"
---

# Live session

- `LiveService` keeps the connected LIVE in memory for Home. `registerSession` (`src/main/events/init.ts`) starts it on `CONNECTED` and `registerConnection` ends it on `DISCONNECTED`. They share their throttled pushes and the likes with `registerStats` through `createLiveHub`.
- `VIEWS`, `LIKES`, `LIVE_SESSION` and `LIVE_GIFTERS` go out on one beat (`createBeat`, `src/main/helper/beat.ts`), so Home draws once for the four. None goes while the window is in the tray or minimized; the ones that changed go once when it shows. So each reads its data when it goes, never when it's asked for, and nothing on stream may use the beat.
- Every `CONNECTED` reply and push comes from `connectionState` (`src/main/helper/events.ts`). Its `live` is true once the session has started (`startedAt !== null`), so a reconnect stays live and a connect in progress isn't. Home and the title bar's tally show LIVE from it, and Home keeps its spinner while `success` is true without `live` or `waiting`. `success` (any platform on, connecting included) is the profile lock.
  - `reconnecting`: the session goes on. Home's status line says Reconnecting… in place of the timer (the user's call).
  - `waiting`: the connector looks for a LIVE that stopped on its own (`.claude/rules/connector.md`), with no session.
- Layout asks `IS_CONNECTED` itself, next to `GET_SETTINGS`, since main pushes `CONNECTED` on its own only as the connection changes. A window reloaded mid-LIVE (`reloadWhenGone`) then knows on any page, for the tally, the profile lock and Update's confirm.
- The gift and coin totals count gifts as they come, through `GiftStreaks` (`.claude/rules/triggers.md`). The feed lists a combo once, on `repeatEnd`, like gift alerts.
- A chat item carries the translation its event came with (`.claude/rules/translation.md`), so items never change once recorded, as `ActivitySection`'s memo expects.
- Joins in a row share one item, up to `JOIN_LIMIT` viewers. A Super Fan's entrance (`SUPER_FAN_JOIN`) joins it too: TikTok sends it instead of a member join.
- The likes stat is the highest `totalLikes` seen (`registerStats`), since TikTok sometimes lowers its total for 30–50 s. It goes back to 0 with the other stats on `DISCONNECTED`, and when TikTok comes back up (`onPlatform`) while other platforms kept the LIVE, since its new room counts from 0.
- `viewers` holds each minute's highest viewer count from `ROOM_USER` since `startedAt`, index = whole minutes since it. A minute without a reading repeats the last count.
- `platforms` keeps each platform's own totals and minutes, for Home's tabs. A platform's minutes start at the session's first, 0 before its first count and after it left, so the tooltip's times stay right.
  - Minute 0's counts push nothing. The first count of each later minute pushes the session once, on the beat, and `DISCONNECTED` cancels a push still waiting.
  - Home draws every minute but the last, then the live `VIEWS` count, so the chart's last bar moves with the readout.
- The feed and the viewers stay after the LIVE ends, until the next one starts.
- `settings.activityFeed` picks the kinds of events the feed keeps from each platform, for every profile. With two or more platforms Home's `FeedModal` has a tab for each (the user's call). Saving drops the items it now hides. Hidden events aren't kept but still count toward the totals.
  - A feed saved before platforms had their own applies to every platform (`ActivityFeedSchema`'s preprocess). An older Tokio reads the new one as everything shown.
- `HistoryService` counts the same span on its own (`.claude/rules/history.md`).

## Home

- Home is the one page without `Page`. Its grid (`.home`) cancels Layout's 32px padding with negative margins and is as tall as the window minus the title bar, so the feed runs down the window's right edge: change it with `.content`'s padding. Its "Dashboard" heading is visually hidden in a 1px box, never `display: none`, since App, Layout and e2e tests and drive-app wait for it to be visible.
- Home's top is a tab per platform, one platform included (the user's calls), in the profile's `platforms` order (`DashboardSection`). Dragging a tab, or Alt and an arrow, changes that order (`Tabs`' `onReorder`, the user's call). Other pages' platform tabs stay in `PLATFORMS` order. A tab holds its platform's field (Twitch's account or its sign-in), its state and its own Connect or Disconnect, the others going on. Removing a platform is closing its tab, with a muted × like a browser tab's (`Tabs`' `onClose`), never on one that's on or the only one (the user found a × beside Connect clunky). A `SET_PLATFORMS` reply resyncs the tabs to what main holds.
- With two or more platforms, Connect all or Disconnect all sits beside the status above the tabs, at full height, not squeezed into the tab row (the user's call). Connect never does nothing: a platform missing its channel, or Twitch without its sign-in, says so in its tab (`needs`), whose name turns red, the ready ones connect, and Home opens the first one that needs something with its field focused.
- Leaving Home saves the names typed without a Connect (`SET_CHANNELS` through `useClose`, the user's call), only the ones that changed and in the profile they were typed on. So do the window closing and the user picking another profile, never an AI's write. A field only emptied keeps the saved name. A field being typed in when another profile loads keeps its text, which is saved in neither.
- Home shows the chart, the numbers and the tops only while LIVE (the user's call), each only with a platform that has it (`liveStats` in `pages/Home/helper.ts`), on one board ruled like Active features under it (the user's call).
  - The chart is a bar a minute (`viewerBars`) in dim rose, the current one in full rose (the user's call): the bars are the LIVE, so the rose isn't decoration.
  - The board keeps its height from one platform's tab to another and as gifts come: two `--tile`s are as tall as a top of three, so change them together. At 1200×800, the smallest window, every feature's status shows under it with all four platforms on.
  - Beside two tops there's little room at that width: Kicks, Bits and gifted subs go without their unit, which the title says, and in Spanish `USD 12.50` and the longest title just fit.
- The numbers follow Home's tabs: a platform's tab shows its own while it's in the LIVE (`livePlatforms`: up now, or with numbers in it, so one that left keeps them), each tab with its viewers now. With two or more in the LIVE, All comes after them and adds them up (the user's calls).
- A platform's tab tops who sent the most in its currency (`PLATFORM_CURRENCY`) and is named by it (Top gifters is TikTok's), each only with an amount. Twitch's, YouTube's and Kick's tabs also top who gifted the most subs, apart (Top gifted subs, `subsByPlatform`), the user's call: one list mixing Bits and subs read as gifts. None on All, which would rank one currency against another.
- Home also asks `GET_LIVE_GIFTERS` (its pushes are in `.claude/rules/history.md`) and `GET_SONGS`, the queue as overlays get it, which `init.ts` pushes (`SONGS`) on every `MUSIC_CHANGE`, unthrottled.
- A feed gift row shows its price in the sender's currency, and nothing for YouTube's Gifts. Feed rows show the platform's icon once the profile uses two or more, and the feed's kinds are the ones its platforms send (`feedKinds`). YouTube's memberships and gifted memberships use `sub` and `giftsub`.

## Super Chats in US dollars

- `LiveService` keeps each Super Chat's amount by currency (`parseAmount`, which reads YouTube's en-US text), and `getSession()` adds them up in US dollars through `RatesService.toUsd` (the user's calls: always USD, no setting). So a Super Chat that came before the rates loaded isn't lost: `usd` is null until they do, and Home's tile shows a dash (`NO_MONEY`). Code that only asks whether it's LIVE, like the uptime tick, reads the `startedAt` getter instead of that copy, and code that reads the numbers often reads `getNumbers()`, which gives the live totals themselves: never change them.
- `RatesService` reads Frankfurter's rates (free, no key, listed in the notices). A failed load gives a warning in the log, no notice, and is tried again on a timer, so the next Super Chat finds the rates. A currency the rates lack is left out of the total.
- **Each Super Chat's own dollars:**
  - `ConnectorService` puts `usd` on each `SUPER_CHAT` as it forwards it (`setRates`, `RatesService.usdOf`), so alerts, Studio, games, history and overlays all get the same value.
  - It's null when the amount can't be read, before the rates load, or for a currency they lack, never a made-up 0.
  - History waits for the rates on its own (`.claude/rules/history.md`), and a Super Chat row's minimum lets one without dollars through (`.claude/rules/triggers.md`).
- Rates load on `CONNECTED` when YouTube is on and when it comes up later (the existing `onPlatform` callback, which holds one listener), and their arrival pushes the session and Studio's numbers again.
