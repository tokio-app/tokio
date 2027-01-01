---
paths:
  - "src/main/services/overlay/**"
  - "src/main/helper/preview*.ts"
  - "src/common/util/catalog.ts"
  - "src/common/schemas/catalog.ts"
  - "src/common/schemas/overlay.ts"
  - "src/renderer/src/pages/Overlays/**"
  - "src/renderer/src/pages/OfficialOverlays/**"
  - "src/renderer/src/components/Iframe/**"
  - "src/renderer/src/components/OverlayModal/**"
  - "src/renderer/src/components/OverlayPreview/**"
  - "src/renderer/src/components/OverlayView/**"
  - "src/renderer/src/pages/Settings/sections/ServerSection.tsx"
---

# Overlays

The gifts `OverlayService.recordGift` saves are described in `.claude/rules/alerts.md`.

## Previews

- The Overlays page shows each overlay in an `Iframe` named `TOKIO_APP-<id>`, loaded from disk through `local-resource:` so previews work with the overlay server off. `postToOverlay` posts `TOKIO_PREVIEW` messages to it, which `@tokioapp/overlay` reads instead of opening a WebSocket.
- The settings dialog (`OverlayModal`) posts the unsaved settings to its own preview alone, so the card and the live overlays keep the saved ones until Save. A Test pressed there reaches only the previews (`postToPreviews`), never the stream, even when the dialog closes before its reply. So does a test reply the page didn't ask for.
- Test sends every live event the active profile's platforms send, each in its platform's shape, as the next moment of a test LIVE (`createTestLive(platforms)`, `src/common/util/samples`). `OverlayService` keeps one per overlay id (Tools → Test overlays' too) and platform list until the app quits. Its callers (`TEST_OVERLAY`, `SEND_TEST_EVENTS`, Overlay Studio's `TEST_STUDIO_OVERLAY`, MCP's overlay test) read the platforms from the profile. The settings' Test carries on the card's.
- Each press ends with sample `tokio:gifters` and `tokio:fans`, both TikTok's and empty without it, then `tokio:live`. Previews and test overlays get them then, not when they load.
- `local-resource:` has no origin, so it's registered with `corsEnabled` and `supportFetchAPI`, and `withPreviewCORS` adds `Access-Control-Allow-Origin: *`. Without them Chromium blocks module scripts, `crossorigin` styles, fonts and `fetch`, so Vite-built overlays never run in previews. `stream` lets an overlay's own sounds and videos load there, and the handler serves them in parts (`videoResponse`), or a long sound's length reads `Infinity`.
- Overlay code can load any `local-resource:` URL, so the handler serves only files inside the overlays folder (`previewFile`). Don't widen it.
- `getConfig`, `saveConfig` and `remove` refuse an id that isn't stored (`_isStored`), so the renderer's id can't point outside the overlays folder.
- `Iframe` shows a preview once its page posts `PREVIEW_READY`, from the script `withPreviewStyles` adds, on `DOMContentLoaded`, or on `load` when the overlay's CSP blocks that script. Not on `load` alone: it waits for every picture, and a photo host that never answered kept previews behind the spinner. `onLoad`, which the settings dialog waits for before posting its settings, fires then too.
- `Iframe` takes its frame out of the page while the window rests (`useResting`, `.claude/rules/app-lifecycle.md`) and loads a new one after, so what was posted to a preview must be posted again on its next `onLoad`, as the settings dialog does.
- The gallery plays only the preview of the card under the pointer, and the settings dialog always plays its own (the user's call): ten playing took two cores for as long as the page was open. The keyboard's focus counts as the pointer, the full size one always plays, and Overlay Studio's picker and canvas do as the gallery.
- `previewHold.ts`, first in every preview's page, stops it while `Iframe` asks (`still`). Each plays a few seconds in view before it stops, and again after a posted message, so a Test plays out and a save shows on the card.
  - It stops only on a whole moment: at any other, Social Links, Fan Level and the gift cards stood still empty or half faded.
  - Out of view it stops at once. It gets no frames there anyway, but six overlays' timers took 10% of a core.
  - CSS animations stop by a style: after `pause()` on one, the overlay's own `animation-play-state` never counts again.
  - jsdom shows none of this. The e2e test covers the basics; look at every official overlay's still in the real app after a change.
- `previewSound.ts`, before it, keeps a preview that opens with `?muted` (`Iframe`'s `sound`) silent until it's told. Chromium mutes only whole pages, and the window's plays the alerts and TTS. It runs before the overlay's own code, so no sound gets out first. A page the overlay frames is still heard.
  - A gallery card is heard only under the pointer, Overlay Studio's picker never, and its canvas with **Canvas sound**. The settings dialog and the full size one always are.
  - jsdom plays nothing. Check a change in the real app with `webContents.isCurrentlyAudible()`, started with `--disable-audio-output` so nothing plays out loud, as the e2e test does.
- `withPreviewStyles` gives previews the app's background (for ClearType text) and hides scrollbars, as OBS's default CSS does. A URL with `?transparent` (Overlay Studio's editor) keeps its own background; the scrollbar rule stays.

## Files

- The Overlays page's **Import overlay** (+) imports a folder, and every card's **Remove** removes its overlay, official ones too (the user's call). Official overlays keeps its own Remove.
- `info.yaml`'s `platforms` (a list, or `any`) is kept on the store's entry, and a gallery card says where its overlay works when that's none of the profile's platforms. Missing means every platform, and unknown names are left out. `tokio` is parsed for the overlays repo's copy of the schema and unused here.
- An import copies the folder a picked link points to (`realpath`), leaving out every link inside, into `.install-<uuid>` inside the overlays folder, checks the copy there, then renames it into its UUID folder.
  - `cp` keeps a read-only mode, which Windows can't rename over, so the copy's `index.html`, `config.yaml` and `config.yml` get the owner's write bit, and so does the staging folder, which copied from a read-only one (a mounted DMG) couldn't hold `index.html.tmp`.
  - A failure deletes the staging folder. One a quit leaves behind, `load` deletes.
- A remove first renames the overlay's folder to `.old-<id>.<uuid>` (a missing folder counts as gone), so a folder another program holds stays whole and stored. Only then does it stop serving it, forget it and delete `.old-*`.
- `load` renames a `.old-<id>.<uuid>` back to `<id>` when that folder is missing and the id is stored (or the store was rebuilt): a crash between an update's renames leaves the only copy there. It deletes every other `.old-*`. Ids have no dots, so the name gives the id back.
  - A put-back that fails keeps the overlay stored, so the next start tries again rather than delete the only copy. A rebuilt store lists it from its `.old-*` folder (`overlayEntry`), since `findOverlays` reads only `<id>` folders.
- `YAMLManagerService` logs why it refused an `info.yaml` or `config.yaml` to `overlays.log`. `processOverlay` parses `info.yaml` with `parseFile`, since `loadFile` takes an empty or comment-only file for a missing one and logs nothing.
- Imports, saves, updates and every start write the settings `config.yaml` holds into the HTML (`processHTML`), only when the HTML changed.
- At each start `load` checks every stored overlay. One that fails isn't served but stays stored, so fixing it keeps its id and OBS link; only an overlay whose folder is missing (`ENOENT`, not a permission error) is forgotten.
- Saving settings writes `config.yaml` first, so settings the schema refuses change nothing, then the HTML with the gifts main keeps, the custom ones too; the renderer doesn't send gifts.
- The `SAVE_OVERLAY_CONFIG` handler sends the saved settings (`tokio:config`) to the live overlays itself, so they get them even after the page closed; the page posts them only to its previews. A save reply updates its overlay even after its dialog closed. It closes the overlay's open dialog only while that dialog's own save is out, since MCP's saves reach the page too.
- A save merges the dialog's values onto the installed version's fields (`mergeOverlayConfig`), so a dialog opened before an update can't write the old version's fields.
- `OverlayService` runs each overlay's file work one after another through `_lock(id)`, so a gift refresh can't write back settings read before a save.
  - A task holding the lock must not call a method that takes it (`_prepare` uses `_readConfig`), or it waits on itself.
  - An install downloads before taking it. An update whose overlay a Remove took out meanwhile fails rather than put it back with default settings.
- Import, remove, install and Tools → Test overlays keep their change when the store file can't be written (`OverlayResult.saved: false`), and the handler follows Feedback in `AGENTS.md`.

## Settings fields

- `OverlayConfigSchema` (`src/common/schemas/overlay.ts`) holds the field types. A table's cells reuse `FieldControl` through `cellField`.
- A `font` field's `""` reads as the overlay's own font: the official overlays use `system-ui`, not Archivo.
- A `table` field's rows are objects of cells keyed by column id. Columns take every type but `table` and `slider`, and `checkTable` refuses a row without exactly one cell of its column's kind per column.
- A merge (`mergeOverlayConfig`) keeps a table's rows up to the new `max`. A cell stays when the old table had a column with the same id and type and the value still fits (`fits`); the others take the column's default.
- A field's `when` may name only fields listed before it that aren't tables (`checkWhen`), so `shownFields` decides in one pass and conditions can't loop. Hiding is the dialog's alone: hidden fields keep their values, which are saved and sent to the overlay. Columns have no `when`.
- `translations` sits next to the text it translates, by language code (the user's call): a section's, field's or column's `name`, an option's `label`, and an input's `placeholder`, from its `attributes`. Main translates the config it replies to `GET_OVERLAY_CONFIG` (`localizeOverlayConfig`: the exact tag, then the base language). A save merges only the values onto the config on disk, so translated names never reach `config.yaml`.
- `command: true` on an `input` field or table input column, and `info.yaml`'s `commands`, register an overlay's chat commands, which Chat translation leaves as typed (`OverlayService.chatCommands()`, `.claude/rules/translation.md`).
- New `config.yaml` keys must be optional, with the old ones keeping their types: older Tokio versions strip a key they don't know (and a save there writes the file without it), but refuse a changed type, such as a `name` that isn't a string.

## Another computer

- A streaming app on another computer opens overlays through `tokio-app.local` pointed at this PC's address in that computer's hosts file or a DNS entry (as the website's docs describe), or at the address itself. Tokio's own hosts-file entry (`services/url`) is only for this PC.
- `ServerService` sets Express's `env` to `production` (`NODE_ENV` isn't set), so an error page for a bad URL shows no stack, and no paths with the account's name.
- `processHTML` appends `REMOTE_SOCKET` (`services/overlay/common`) to every setup block. On a page opened on port 37891 from a host other than `localhost`, `127.0.0.1` or `[::1]`, it wraps `WebSocket` so sockets to a loopback host on that port go to `location.host`.
- A page Tokio doesn't serve gets no setup block, so it must connect to the Tokio PC's address itself.
- **Settings → Overlay server** lists `ServerService.networkAddresses()` (`GET_NETWORK_ADDRESSES`), each the IP alone, what a hosts file or a DNS entry needs.
- A start that finds its port taken leaves the setting on and tries again (`retryServer`, `init.ts`): turned off, no later start tried, and every source stayed blank. So `ServerService.running`, not the setting, says whether it listens.

## Official overlays

- They come from the catalog `tokio-app/overlays` (locally `../tokio-overlays`, with its own `AGENTS.md`) publishes with each release, `https://github.com/tokio-app/overlays/releases/latest/download/overlays.json` (its format is in that repo's `README.md`), listed on **Official overlays** (`/overlays/official`). A catalog that renames or removes a field needs `CatalogOverlaySchema` and `parseCatalog` to read both.
- That repo's `scripts/lib/schema.js` copies `OverlayMetaSchema`, `OverlayConfigSchema` and the setup block's `SCRIPT_REGEX` (`services/overlay/common`), so its builds are checked the way `processOverlay` checks an import. Update the copy when any of them, or what `processOverlay` accepts, changes.
- An entry's `translations` are its `description`'s, read as a setting's are (`inLanguage`). The page shows and searches them, and the website shows them; MCP's `official_overlays` stays in English.
- `OverlayService.getCatalog` keeps the catalog for `CATALOG_TTL_MS`, but never a failure. The page ignores one that comes while a catalog shows.
- `parseCatalog` (`services/overlay/common/catalog.ts`) drops entries that don't parse (`CatalogOverlaySchema`) or whose zip isn't under `https://github.com/tokio-app/overlays/releases/download/`, and previews from anywhere else. Only fetch that prefix.
- Each entry's `platforms` comes from the overlay's `info.yaml`, left out for `any`, and an unknown name in it is left out too. The page lists only the entries for the profile's platforms, plus the installed ones whatever their tag, so they can still be updated and removed (tag and filter, the user's call). The filter is the page's alone: main's catalog, installs, auto-updates, the gallery's update dot and MCP's `official_overlays` keep every entry.
- Versions for newer Tokio builds (the contract with that repo's `release.js`): an entry's top level is its newest version that needs no minimum Tokio, the only one builds from before `versions` read. `versions` lists the newer ones, newest first, each with `tokio`, the first Tokio that runs it. `parseCatalog` picks the first that parses and this Tokio runs, else the top level, and leaves out an entry only newer builds run without counting it as dropped. Nothing after it sees `versions` or `tokio`, so installs, updates, `catalogState` and MCP judge the picked version.
- The renderer sends the id and the version its card shows (`INSTALL_OVERLAY`), and MCP's `install_overlay` the version it judged; main looks the entry up in its catalog, so it never downloads a URL from the renderer.
- Main may have fetched the catalog again since the card showed, so the handler refuses a breaking version (`catalogState`) other than the one sent: it replies `GET_OVERLAY_CATALOG` with the new catalog, so the card asks first, and warns. A newer version that isn't breaking installs.
- The handler and `updateAll` hand `installFromCatalog` the entry they judged, so a catalog read again in between can't install a breaking version.
- `installFromCatalog` checks the zip's size and SHA-256 against the catalog and extracts it (`extractZip`, refusing paths outside the folder and files that add up to more than `MAX_UNZIPPED_BYTES`) into `.install-<uuid>`, then checks it like an import.
- Renaming it into place (`renameWithRetry`, which retries while Windows antivirus or indexers hold the folder) keeps it on the same drive and the old version whole until the new one is in. A failed rollback logs the `.old-<id>.<uuid>` folder that holds the old version.
- An official overlay's folder, id and URL path are its catalog id (`http://tokio-app.local:37891/gift-jar/`), and it's stored with `external: false`. Imported overlays get a random UUID, which is how `findOverlays` tells them apart when the store is rebuilt.
- Keeping the catalog id over generated ids is the user's call: readable URLs survive removing and reinstalling, so OBS links keep working. A random id adds no security, since the socket accepts any id and every client gets the LIVE events. Don't propose switching.
- `info.yaml`'s `size` is the room it needs in Overlay Studio (`.claude/rules/studio.md`). One Tokio can't use is left out instead of refusing the overlay, which may have had a `size` of its own before.
- `CatalogOverlaySchema` refuses the ids in `RESERVED_IDS`, the first segments of the paths Tokio serves itself (`.claude/rules/served-pages.md`).
- A rebuilt store takes back only folders named the way Tokio names them: a UUID, or an id `CatalogOverlaySchema` accepts. Express 5 can't mount a copy like `gift-jar - Copy (2)`.
- `rebuildRoutes` skips, and logs, an id it can't mount, so one an older store still holds doesn't stop the server's start.
- An update keeps the saved settings that still fit the new `config.yaml` (`mergeOverlayConfig`). Streaming apps keep the old page until refreshed.

### Automatic updates

- Installed official overlays update on their own while `settings.overlayUpdates.auto` is on, the default (the user's call). `setAutoUpdate` runs `updateAll` on the app updater's timings (`STARTUP_DELAY_MS` after the first `LOAD_APP`, then every `CHECK_INTERVAL_MS`), each pass inside `track()`, so a quit waits for a folder swap.
- A new first version number (2.0.0 after 1.4.2) is a breaking update, `catalogState`'s `"breaking"`, and so is a version that doesn't start with a number. Tokio never installs one on its own: the user hears about it and confirms it from the card's **Update** (the user's call). The overlays repo bumps that number only for a breaking change.
- Nothing asked for a background update, so `reportOverlayUpdates` (`events/pages/updates.ts`) pushes `GET_OVERLAYS` and sends the notices. A breaking version's notice repeats at most once a day. The failure warning has its own key: the default one is a manual update's, which it would mute for a day.
