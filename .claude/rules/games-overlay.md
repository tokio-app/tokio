---
paths:
  - "src/main/services/server/games*"
  - "src/common/games/board.ts"
  - "src/common/games/overlay.css"
  - "src/common/games/sprites.ts"
  - "src/common/games/picture*.ts"
  - "src/common/util/games*"
  - "src/main/helper/games.ts"
  - "src/renderer/src/pages/GameOverlay/**"
  - "src/renderer/src/pages/Games/sections/Overlay*"
  - "src/renderer/src/pages/Games/useGameSettings.ts"
  - "src/renderer/src/pages/Games/useOverlayTest.ts"
  - "src/renderer/src/pages/Games/PicturePicker*"
---

# Games overlay and Minecraft pictures

Builds on `.claude/rules/games.md`. On a game's overlay, each shown action is a row with the event's pictures or text, a pixel arrow, then the picture and name the streamer picked. The game's page previews it over its URLs, and **Edit overlay** opens its editor.

- `/games/<game>/` shows every column that has rows, side by side (Horizontal's each under the last), as Overlay Studio's canvas draws **All columns** (`games-columns`), with the same board. `/games/<game>/<column>/` shows one. Every page connects with the id `GAMES_PATH` and keeps its own game's rows and look from what main sends for all.
- Minecraft's look is `Profile.games.overlay`, every other game's `games.looks.<game>` (`gameLook`). An action's row is `GameActionSchema.overlay`, where `""` texts are automatic.

## Rows

`gameOverlayRows` (`src/common/util/games.ts`) is shared by main and the preview. Its automatic texts are in the app's language; mob and item names stay English.

- An action shows when it's enabled, `show` is on, and it has a picture or a name.
- Follow, Share, Like, Chat and Super Fan get Tokio's own pixel art (`EVENT_SPRITES`), never TikTok's artwork, over pictures the streamer picks (the user's call). Super Fan's crown, not a star, was the user's pick.
- An event with pictures shows only them, and its action's settings have no event text field; the page keeps the text, hidden, for when every picture fails.
- Several pictures crossfade every `ROTATE_MS`. In one at a time a row starts from its first and its turn lasts until each has shown.
- **Chat** has `withText`: its side never gets `has-picture`, so its message shows by its bubble, with **Pictures only** too, and its settings keep the event text field.
- With a picture, the first mob's, item's or mod step's amount (`gameCount`) goes on its corner like a stack and leaves the automatic name; without one it stays in the name.
- Amounts and likes are short from 10,000 on (`formatAmount`: 12.5K, 100K), and never rounded up, since they say what a gift gets. Under that the short form is no shorter (1.5K) or longer (1.25K). What ran (`modStepName`) keeps the whole number.
- A timed morph before any mob or item counts too: its seconds go on the picture's corner and never in the name, so without a picture they don't show (the user's call). In Sticker they, and a mod step's seconds, sit top right, since bottom right runs under the sticker (`games-timed`, the user's call). An amount stays bottom right while it fits beside the sticker, and wraps to the top when it doesn't: the user saw 100000 lose its first digit there. The wrap is the stylesheet's, so it holds for any font and size.
- **Pictures only** is the look's job, so rows carry both texts: it hides a text next to a picture, and a side without a picture keeps its text.

## Page and pushes

- `ServerService` takes a column only when it's digits, so the pictures' folder under `/games/minecraft/` passes on.
- `sendGamesOverlay(services)` (`src/main/helper/games.ts`) goes out when a games page connects and after anything that changes the rows: the active profile's games, the TikTok or custom gifts, its emotes, the pictures library, the active profile, the language. Never after a failed save.
- `sendGamesRun(services, id)` lights the row for `LIT_MS` after its last run, so a burst glows steadily. `GamesService.onRun` fires once per run, never for an action's **Test** or an offline drop; the overlay's own Tests send it through `TEST_GAMES_OVERLAY` (`useOverlayTest`).
- One at a time jumps to the lit row and holds it, unless the row it shows is still lit: otherwise two actions on one gift would flip every run.

## Stylesheet

- `createGamesBoard` (`src/common/games/board.ts`) draws every column, on stream (`games.html`) and in the app (`OverlayPreview`), and `src/common/games/overlay.css` is its one look: the page inlines both, so they can't drift. The host sets `--games-size` and the room to fit (`room`), and follows `served-pages.md`'s Chromium 103 rules. The board sets classes like `has-picture`, since there's no `:has()`.
- A change to the rows draws their column again from new nodes, in the app too, so it draws nothing while they're the same.
- Pictures float over the game with a halo along their shape, no box behind, gifts and Minecraft pictures alike (the user's call: no black backgrounds).
- A lit row's texts take the accent and its pictures glow, at once and without moving. A streaming program redraws the whole browser source for every frame that moves, and with likes and gifts coming all the time some row is always lighting up: the pulse these pictures had nearly doubled TikTok LIVE Studio's processor use, and pulsing only once saved nothing.
- A Minecraft picture drawn at twice its size or more gets `games-pixelated` (`sharpen`). Gifts and smaller scales stay smooth, since Chromium's `pixelated` is nearest-neighbor when shrinking too.
- **Sticker** (`games-sticker`, the user's reference) drops the arrow: the event's picture sits on the action picture's bottom left corner. Its rows are each a grid, the sides `display: contents`, so rules for the other formats use `:not(.games-sticker)`.
  - The action's picture sits in a square that holds the overhang, so `fit` counts it. Without that picture (no `has-result-picture`, cleared too when it fails) the event's takes its place.
  - Its row has a fixed height and `minmax(0, 1fr)` rows around the texts: with plain `1fr`, Chromium sized them from the pictures and the texts landed off center.
  - With **Text below pictures** its column is wide enough to count the overhang.
- Arrow with **Text below pictures** tells a text with no picture beside it from the markup's order (`:last-child` on the event's side, `:first-child` on the result's), and keeps it on the pictures' line. Everything aligns to the top so the arrows stay there.
- `horizontal` is a `layout`, so it can't be on with one at a time. Its gap between rows is wider than any inside one, so each reads as one recipe.
- **Event pictures** sizes the gifts, emotes and sprites, not the action's picture (`--games-event-scale`). Every size that follows from it is a `calc` of it. The variables hold `em`s, so every element using them has the overlay's font size.
- **Counts** (`count_size`) scales both `games-count`s by `--games-count-scale`. `fit` measures `.games`, not the overhang, so Medium and Large pad each column's list; Small has none, so older profiles look the same. A count wider than its picture shrinks to it (`narrow`), or a long one is cut at the source's edge.
- jsdom lays nothing out, so where the counts go is checked in `e2e/app.spec.ts`.

## Editor

- The overlay has an editor of its own like Overlay Studio's (the user's call): the actions by column, the overlay over the game's drawing, and the picked action's settings, or the look while none is picked. The game's page keeps the preview, the URLs and **Edit overlay**.
- It takes Overlay Studio's editor's classes (`studioeditor.module.css`), so a change to its panels or rows shows here too.
- Close, Escape, and a click past the rows of the list or the stage go back to the look. Focus in the settings then goes to the action's row.
- Dragging a row (or ArrowUp and ArrowDown on its grip) moves its action in `games.actions`, the one order of the overlay and the Actions list, and into another column too (`placeAction`). In an empty column, only its column changes.
- An action whose column the look no longer has shows in the last one (`columnOf`, as `gameOverlayRows`) and keeps its own until it's moved.
- Horizontal calls columns rows, but the saved `columns` and `column` and the URLs stay the same: column 2 becomes row 2.
- **Text** is one choice saved as two switches, `pictures_only` and `text_below` (`textPlace`), which MCP sets one by one.
- On the stage each row has a button over it, placed by what `OverlayPreview` measures (`onDraw`): in most formats a row is only cells of its column's grid, with no box of its own.
- **Name** and **Event text** save as they're typed, unlike what a LIVE reads (`.claude/rules/renderer.md`, Keyboard), so the stage follows them (the user's call).
- One at a time turns to the picked action and stays on it (the board's `hold`). A Test of another shows that one for its turn.
- The game's page and the editor both edit `games` (`useGameSettings`). Leaving one sends its last change before the other asks for the profile, and main answers after it's saved (`getProfileData`'s `fresh`).

## Pictures library

- Tokio's own (`GAME_PICTURES`) are drawn by us in the events' pixel style, never copied from a game: its artwork can't ship in the app. They go in the rows as `data:` URLs, like `EVENT_SPRITES`. Saved actions hold their ids, so never rename one.
- Everything a mod game does has one, and Minecraft's hazards, helps, times and weathers, which `pictures.test.ts` checks. A new action shares a picture in `pictures.ts` or gets its own in `picture-pixels.ts`. A tool viewers take away shows its own crossed out (`no_<id>`), with nothing to draw.
- `overlay.picture` is `auto` on new actions: the picture of what the steps do now (`actionPicture`), so a changed step never keeps the last one's. A pick fixes it, and **Clear** leaves the text. Actions saved before them load with none, so nobody's stream changed. The library's `image` covers it.
- One library for every game (the user's call), shared by all profiles. Its names keep Minecraft's, since MCP's `minecraft_pictures` kind is a tool contract: `settings.minecraftPictures` (`{ name, file }[]`), files in `Folders.minecraftFolder` (`~/.tokio/games/minecraft`), named by a hash of their content.
- A rebuilt store recovers the folder with `_findFiles`, named from the actions' `image`s, else "Recovered picture N".
- Imports go through `importFile` (`src/main/helper/library.ts`, shared with `AlertsService`).
- The overlay server mounts the folder at `MINECRAFT_PICTURES_PATH`. The windows load `tokio-media:///games/minecraft/<file>` (`getPicturePreviewURL`); `mediaFile` serves only images right in that folder.
- `IMPORT_MINECRAFT_PICTURE` adds every picked file (one bad file doesn't stop the others) and gives the action the first. When the library can't be saved, `MINECRAFT_PICTURES` (what main holds) goes before the failure; the picker shows the failure itself.
- `REMOVE_MINECRAFT_PICTURE` takes it out of the library, then off every action in every profile (`removeFromGames`), and only then deletes the file: a profile that can't be saved keeps it. `MINECRAFT_PICTURE_REMOVED` clears it from the actions a page holds, so its next save doesn't bring it back.
- `PicturePicker` is the shared `LibraryPicker` with `stays` (it stays open after a pick). Browses are numbered as in "Request numbering" in `.claude/rules/alerts.md`.
