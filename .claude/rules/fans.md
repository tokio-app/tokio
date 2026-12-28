---
paths:
  - "src/main/services/fans/**"
  - "src/renderer/src/pages/Fans/**"
---

# Fans

`FansService` (`src/main/services/fans`) keeps the fans the active profile has seen in its LIVEs: TikTok's fan club, and the other platforms' subscribers (Twitch, Kick) and members (YouTube), the user's call. Overlays get TikTok's as `tokio:fans`, and **Tools → Fans** lists every platform's. TikTok sends a viewer's fan level only when they do something in the LIVE, so an overlay learns from here about fans it hasn't seen since it loaded.

## Recording

- A fan is keyed by `UserData.userId`, since handles change. Viewers without one are skipped.
- The user of each `FAN_EVENTS` event with a fan level of 1 or more updates their entry: name, handle, level, `fanBadge` and `seenAt`. A level of 0 changes nothing, since a missing badge isn't proof they left the fan club. ROOM_USER's ranks carry no badges, so they're left out.
- `superfan`: chat and gifts carry TikTok's flag (`isSubscriberOfAnchor`), so they set it either way, and `SUPER_FAN` and `SUPER_FAN_JOIN` set it. On the other events only the Super Fan's badge sets it, and a missing one keeps what's known (`SUPERFAN`).
- **Twitch's, Kick's and YouTube's fans** are their subscribers and members:
  - Recorded when an event's viewer wears the subscriber, founder or member badge (`superfan`, which the providers set), or on a `SUBSCRIBE`. A missing badge changes nothing, not even `seenAt`.
  - Their records have `platform`, `fanLevel` 0, `fanBadge` "" and `superfan` true.
  - `months` is the most known of the record's own, the badge's (`UserData.subMonths`, `.claude/rules/platforms.md`) and a sub's `months`: YouTube's badge says only its milestone.
- A new live event with a `user` goes in `FAN_EVENTS`, and in `SUPERFAN` when it tells whether they're a Super Fan. Kick's Kicks stay out, as Twitch's cheers do: their viewer comes without badges, so they'd record nothing.
- Up to `MAX_FANS` per platform in each profile, when recording a new fan and when loading. Each platform drops its own fan not seen for the longest first, in the `Map`'s order, which the file keeps.
- No profile pictures (the user's call): TikTok signs their links (`x-expires`) and they expire about 2 days after they're sent. An overlay takes a fan's picture from their live events.
- `fanBadge` is the fan badge's picture (`getFanBadge` in the connector): TikTok's fixed, unsigned file, one per 10 levels and with no number, so overlays draw `fanLevel` next to it.

## The file

- Clones and imports start with no fans.
- `load(file)` runs at startup even when the profile didn't load. A file that's there but doesn't load (held at startup too) is left as it is, and nothing is recorded for that profile until a later load. `load` then gives false, and startup and a profile switch warn (`FANS_LOAD_FAILED`).
- Saved when it changed, as Persistence in `AGENTS.md` describes, and also on `DISCONNECTED`. A failed background save warns once per `REPEAT_NOTICE_MS` (`FANS_SAVE_FAILED`).
- With nothing to save, `save()` returns how the last save went, so a switch waits for one still writing. A `load` waits for one too.

## Overlays

- `{ type: "tokio:fans", data: { fans } }` holds TikTok's `SENT_FANS` highest levels, then the most recently seen (`list()`). The other platforms' stay out, so a fan-level overlay never fills up with subs (the user's call).
- Each client gets it as it connects, whatever its id (Tokio's own pages ignore it). After that, all but those pages get it after each load, and on changes through a `FANS_PUSH_MS` `throttle` that reads the list when it fires.
- The SDK (`@tokioapp/overlay`) types it as `TOKIO_EVENTS.FANS`.

## The Fans page

- `GET_FANS` replies `FANS` with every platform's fans (`all()`), in `PLATFORMS` order. Nothing is pushed: Tools' list and the page ask again on each `GET_PROFILE` reply (a profile switch), a failed one too.
- **Tabs** (the user's call): the profile's platforms plus any a saved fan is on, then All with two or more. With one platform there's no tab row.
- **Twitch's, YouTube's and Kick's tabs** show no Super Fan word, since every one of them is a subscriber or member.
- **All:** the most recently seen first, each row with its platform's icon. Nothing is ranked across platforms (the user's call).
- **Super Fans only** (the user's request) combines with the search, and shows on TikTok's tab alone.
- Fans can't be removed from the page.
- Only the rows in view are drawn (`FanList`), so a row's styles and `aria-posinset` go by its index, never by its neighbours in the DOM. In tests jsdom gives every row 600 px: mock `offsetHeight` to draw more than a few.
