---
paths:
  - "src/renderer/src/pages/Studio/**"
  - "src/main/events/pages/studio*"
  - "src/common/schemas/studio*"
  - "src/common/types/studio.ts"
  - "src/common/util/studio*"
---

# Overlay Studio

**Overlay Studio** (`pages/Studio`), a page of the sidebar and not a tool (the user's call), lists the streamer's own overlays; each opens in the editor (`pages/StudioEditor`, `.claude/rules/studio-editor.md`). They live in `settings.studio`, shared by every profile like the overlay library, and each is served at `/studio/<id>/` (`STUDIO_PATH`, `getStudioOverlayURL`). What main does with live events is in `.claude/rules/studio-reactions.md`, the stage that draws the overlays in `.claude/rules/studio-stage.md`, the cameras in `.claude/rules/studio-camera.md`.

- `studioView(overlay, deps)` (`src/common/util/studio.ts`) resolves the elements into one stage layer per group or standalone element, hidden ones left out; a `z` counts them too, so hiding one doesn't renumber the rest. Main (`src/main/helper/studio.ts`) and the editor pass their own `deps`, so the page never fills text or matches triggers.

## Data

- An overlay's `items` go back to front: groups (`StudioGroupSchema`, `kind: "group"`) and standalone elements; a group's `elements` too. Groups don't hold groups, and ids are unique across groups and elements.
- A group reacts as one, with an element's reaction fields (`REACTION`), while its elements keep their own When inside it (the user's call). Its `rotation`, `flip_x` and `flip_y` are its frame's in the editor: its elements save the result of moving, scaling, turning and mirroring it. Its `opacity` is its layer's, on stream too.
- The loop is `idle`, not `loop`, which a media element's video has. Exits pick from the entrances' list (`STUDIO_ENTRANCES`), whose `slide` slides up, as older files saved it.
- An element's (`StudioElementSchema`) name is `label` (`""` for what it shows; not `name`, a media element's file name): elements take names of their own, like groups (the user's call). It locks and hides like a group (the user's call), and is locked or hidden when it or its group is. `rotation` is degrees clockwise, -180 to 180.
- `StudioOverlaySchema` (`src/common/schemas/studio.ts`) is the strict schema, for IPC and the store's mutators. It validates without transforming (no trims, clamps, rounding or `.catch`): `useAutosave` settles a save only when main's echo deep-equals what it sent. For the same reason the editor builds only schema-shaped objects, since Zod drops unknown keys.
- `StoredStudioOverlaysSchema`, for `settings.studio` (`.default([])`), drops an element, then a group, then an overlay that doesn't parse (a newer Tokio's kind after a downgrade, a hand edit) instead of failing the store, which would reset every setting. Guides it can't read are dropped (`.catch`), not the overlay, and a group's reaction field it can't read takes its default (`orDefault`), so a newer Tokio's animation doesn't drop the group's elements. An overlay saved before groups, with `layers`, loads with each layer as a group (`withItems`).
- Every picture kind (`StudioPictureKind`) and embed crops and rounds up to a circle (the user's call): `crop` is the fractions cut from each side, which can't meet, and `rounding` a % of the shorter side of what shows (50 is round, a viewer's default). A cropped embed's page is laid out at its uncropped size (box / kept fraction).
- Resizing an embed zooms it, as it does a picture (the user's call: its box cut the overlay off). `viewport`, each view's own, is the least room its page gets, in the page's px, and the page is scaled to fill its box (`embedZoom`). It's null until the first resize, a page as big as its box, so what was placed before zooms existed stays as it was. Whatever changes an element's size goes through `resized`, which sets it; a crop doesn't.
- An installed overlay's `size` in `info.yaml` is the room it needs: the box a new one starts in, zoomed to fit a smaller canvas, and the least a resize or a swap gives its page. In the usual 720 px box most of the page is empty, and shrinking it to fit left the overlay tiny. `fill` is for one that fills any page (the jars) and never zooms, which would blur its canvas.
  - Never add an overlay to Tokio by id (the user's call: "something that can scale"). `OFFICIAL_SIZES` (`src/common/util/studio.ts`) only holds the ten released before `size`, for their versions without it.
  - `layoutUnit` lays out the other view without the installed ones' sizes: main and the editor must get the same boxes whatever each has loaded, or main's echo never matches the editor's save.
- The shapes (`STUDIO_SHAPES`) are the user's picks, each filling its box; a rectangle is the default, and older files'. A polygon's `sides` and a star's `points` go 3 to `STUDIO_MAX_CORNERS` (12, the user's call); each shape keeps its own count, so switching back finds it. Fill and border are each on or off, the border inside the edge (the user's call).
- A list shows rows of one `source` (`.claude/rules/studio-reactions.md` has where they come from). Picking `giftsubs` moves a list on a platform without gifted subs to the profile's first that has them.
- Its rows have one fixed layout, no templates (the user's call): the picture or initial, the name, a chat's message after it, and on the right the value (`listRow`), a gifter's amount in their platform's currency (YouTube's in US dollars through `listInUsd`, Bits as a count) or a gift's picture and count. The editor's sample rows follow the same rule. Chat's newest is at the bottom, the others' newest or biggest on top (`elementView` turns chat's over).
- A media element has its video's cut (spreads the alerts' `CUT`), `loop` (on by default) and `volume`; an image ignores them. Another file (`setMedia`) starts uncut and keeps its volume and loop, as alerts do.
- A sound element (`kind: "sound"`) plays in the overlay, each browser source on its own (the user's call: the streamer mutes one in OBS). It holds an alert's fields, so the alerts' pickers serve it: `sound` (a library basename, cut) or `tts`, which wins when both are set.
- An overlay also saves the editor's `rulers` and `guides`. The stream never gets either.
- The caps (`STUDIO_MAX_ELEMENTS`, `STUDIO_MAX_GROUPS` and the rest) stay tight: each autosave rewrites and flushes the whole `tokio.json`.
- A media element saves a library basename; the only URLs an element saves are an emote's `image`, kept to `https:`, and a web page's (see Embeds).

## Two views

With `both_views` (the user's call), an overlay has a portrait and a landscape view, each its own browser source (`?view=`). Each element has its own place, size, turn, flips and hiding per view, a group its own turn, flips and hiding; everything else is shared, crop fractions included. Flips follow the view too, or a group's flip in one view would mirror its elements in the other.

- `size` and the top-level box fields stay the first view, the one the plain URL shows. The second is each item's `other` (null in a one-view overlay) and the overlay's `other_guides`; `rulers` is shared. Not a third `size`: an older Tokio's stored schema would drop the whole overlay. An older Tokio strips the new fields and shows the first view, and its next save of that overlay drops the second.
- `sound_view` picks the view whose page plays the overlay's sound, both by default (the user's call: a stream that shows the two played it twice). `playsSound` is the one check: `studioView` gives each view its `sound`, the page silences its stage by it, and an embedded alert's page gets `?muted`. Nothing of ours can mute a web page, nor what an imported overlay plays, so those play in both.
- `otherView` (`src/common/util/studio.ts`) swaps every box, the groups' own and the guides, and is its own inverse: each consumer works on "the overlay as that view shows it" (`inView`) and saves by swapping back. The swap names every key, so main's echo still deep-equals.
- `settleViews` lays out the missing `other` boxes with both views (`layoutOther`, whose comment has the rule) and nulls them all with one, so a leftover or pasted box never stands for the wrong canvas. Every save path settles (the editor's and MCP's). Laid-out boxes are whole px, never `-0`, which would come back from main as 0.
- It imports `extent` and `unionBox` from `src/common/studio/stage.ts`, which has no DOM at module level, so `common/util` stays safe for main.

## The list page

- The page picks the id (`crypto.randomUUID()`) and opens a new overlay only once the `STUDIO` list holds it, so a failed add opens nothing.
- Duplicate sends `ADD_STUDIO_OVERLAY` with `copy`, the source's id, and stays on the list (the user's call). `addStudioOverlay` copies everything the source holds, element ids too, so an element id is unique only within its overlay: key anything per element by its overlay too.
- New overlay and Duplicate count the names they sent as taken until a `STUDIO` reply lists their id, so quick clicks get different names.
- `addStudioOverlay` refuses an id that isn't a UUID or is taken, since it becomes the URL and the socket id. Every handler in `src/main/events/pages/studio.ts` replies `STUDIO` with the list main holds, failures included, and warns `main.studio.missing` for an overlay main no longer holds.

## Embeds

- On stream each is an iframe at its real path (`/<id>/` for an installed overlay), and a web page at its URL. An installed overlay that isn't served gets `src: null` and draws nothing; reinstalling it (official overlays keep their id) re-sends the views and it shows again.
- A `games` source without a `game` is Minecraft's: older versions saved none, and drop it when they save. `STUDIO_GAMES` leaves out Tokio's Roblox games while they're hidden, since MCP's `describe` lists its values.
- An alert's box follows the active profile (the user's call): `profiles` holds each profile's own alert by the profile's file, which a rename keeps, and `id` the first one picked, for the profiles not in it. `pickedAlert` is the one lookup. A pick writes only the active profile's entry, never `id`, or a profile showing `id`'s alert would lose it, and it keeps the crop, which the profiles share.
  - A clone has its original's alerts under a new file, so `cloneProfile` writes its entries (`_clonePicks`) and `CLONE_PROFILE` replies `STUDIO`. A deleted profile's entries stay: its backup, imported under the same file, finds them.
- A web page (`{ type: "url", url }`) is the one embed from outside Tokio, `""` until one is typed, which draws nothing. `isWebPageURL` (`src/common/util/web.ts`) keeps it to http or https, no user or password, at most 2048 characters, and never `SERVER_PORT` on any host: a page on Tokio's port could be same-origin with the Studio page framing it, and a same-origin frame with scripts and `allow-same-origin` lifts its own sandbox and reads the page, the camera key included. The strict schema refuses any other, through IPC, MCP and the editor alike.
- `StudioSource` has one union member per `type`, so a chain of `if`s on `type` narrows to the last.
- An overlay embedded twice, in one studio overlay or two, shares its settings and saved state, as two browser sources of it do.

## Library sweep

- `REMOVE_SOUND` and `REMOVE_MEDIA` (`.claude/rules/alerts.md` has the order and a failed write) also clear the file from every studio element that plays it (`removeFromStudio`): the element stays, a sound's message too. The editor's half is in `.claude/rules/studio-editor.md`.
