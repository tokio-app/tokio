---
paths:
  - "src/main/services/games/index*"
  - "src/main/events/pages/games*"
  - "src/renderer/src/pages/Games/index*"
  - "src/renderer/src/pages/Games/helper*"
  - "src/renderer/src/pages/Games/ready*"
  - "src/renderer/src/pages/Games/ActionPicker*"
  - "src/renderer/src/pages/Games/sections/ActionsSection*"
  - "src/renderer/src/pages/Games/sections/MinecraftSection*"
  - "src/renderer/src/pages/Games/sections/ModSection*"
  - "src/common/types/games.ts"
  - "src/common/util/games.ts"
---

# Games

The **Games** page connects games to Tokio: Minecraft Bedrock Edition by itself, Java Edition through the Tokio mod (`../tokio-game-mods/minecraft`). A game action is an Alerts-style trigger plus steps, for one edition. The socket is in `.claude/rules/minecraft-connection.md`, the commands in `.claude/rules/minecraft-commands.md`, the overlay and the pictures library in `.claude/rules/games-overlay.md`. Mod games (`MOD_GAMES`) join through their own Tokio mods, each its own edition with only `mod` steps: `.claude/rules/mods.md`, and `.claude/rules/mod-installs.md` for installing them.

## Actions

- `GameActionSchema`'s `edition` defaults to `"bedrock"`, so actions saved before Java are Bedrock's.
- `settings.games` (the connections' switches) is in the store, the same for every profile; the actions (`Profile.games.actions`) belong to the profile.

## Runs

- `registerDispatch` (`src/main/events/init.ts`) calls `GamesService.handle` next to the alerts, whatever features are on. Matching is in `.claude/rules/triggers.md`.
- **Every gift** runs once per gift added. A Like action counts the likes from all viewers toward its `likes_every`, the rest carried over, as the timer does. A lowered `likes_every` keeps less than one run of them, so the next like sets off no burst.
- Gifts and likes are never capped (the user's call: every gift and like count runs). An action on any other trigger takes no new runs while its backlog holds `MAX_BACKLOG`, the one being sent included.
- Each action has a FIFO backlog of batches (one run's filled commands, `times` left). `_pump` serves it one run at a time, `RUN_GAP_MS` after the answers, and actions pump side by side.
- Before each run `_pump` checks the latest `games` and the game; its comments say when the rest drop. Filled commands stay as accepted.
- A switch or a pause (`stopRuns`) drops only the batches queued before it (`_switches`), so runs queued after a Resume still go. The run being sent stops at its next gap between mobs (`{ wait, gap }`, from `spaced`), never inside a launch's wait: cut before its teleport, the player keeps rising and can fall to their death.
- Whatever changes the active profile's games calls `setGames`. A profile switch passes `switched`, which stops every backlog (the user's call), since clones and imports keep action ids.
- A game replaced midway by one of its edition fails only the unanswered commands (`dropped`), with no notice: the run counts as done and the backlog goes on in the new game.
- `dispatchGames` isn't awaited, so a backlog never holds up other events.
- The connector's `DISCONNECTED` calls `clear`, which forgets streaks and counted likes, not backlogs.
- A game of the other edition counts as none (`_unreachable`). A failure that leaves no game of the action's edition stops `_send` there without waiting out its waits, so the backlog drops before Minecraft can come back.
- **Test** (`TEST_GAME_ACTION`) runs the steps once with a sample of the trigger's event (Emote uses a chat with an emote) on the platform the page or MCP resolved (`samplePlatform`). Its `request` comes from a module-level counter, so a late reply from before leaving the page is dropped. MCP's test sends 0.

## Notices and logs

- A status change is logged once, at debug (an error status at warn), never per command. An error status comes with an English `cause`, which `GamesService` logs, never the translated `status.error`.
- A failed listen at startup keeps the setting on and warns once (`GAME_LISTEN_FAILED`); after that only the page's status shows it.
- `reportGameError` (`src/main/helper/games.ts`) turns `onError` into notices. `GAME_NOT_CONNECTED` is keyed by game, for 60 s, and names the edition, since the other one may be connected. `GAME_COMMAND_FAILED` and `GAME_BACKLOG_FULL` are keyed by action, for `REPEAT_NOTICE_MS`. Tokio's own failures carry their locale `key`, so the log line can be English.

## Renderer

- Each game has its own page on the website, under `/docs/features/games/`. The Java steps link to `MINECRAFT_MOD_DOCS_URL`, the `#java-edition` anchor on Minecraft's, and a mod game's setup to its page (`MOD_DOCS_URLS`). Versions up to 0.6.0-beta.1 link to `#java-edition`, `#playrooms` and `#ball-picker` on the Games page, which moves them on: keep that working.
- `ModPanel` is every mod game's connection. `isMinecraftEdition` (the page's `helper.ts`) guards what fits only Minecraft: the edition select, the tabs, `withEdition`.
- The mod's README's commands must match the page's (`MINECRAFT_CONNECT_COMMANDS`).
- The trigger picker offers `GAME_TRIGGERS`: `TRIGGER_OPTIONS` without Super Fan join, Member join, Envelope, Super Fan Box and Music change (the user's call). The schema still takes them, so an action saved with one keeps running.
- `min_coins` and `roles` aren't offered, and `handle` matches without them, so ones an older MCP saved can't skip events.
- **Actions** opens on the connected game's edition, else Bedrock unless only Java has actions, remounting per profile (`key={loads}`). It turns to a game's edition when one connects; one that leaves keeps the tab. An action whose edition changes takes the tab with it, so it stays in view.
- Its title folds it, so the overlay gets the room; the body is `hidden` so actions keep their state. Its one **Add action** sits in the body under the tab's actions, none in the header (the user's call).
- **Add action** opens the game's ready-made actions (`readyGroups`), each with a picture for the overlay and an amount to start from: its 12 best, then everything its mod does by group, or Minecraft's hazards, helps, times and weathers (the user's call). None of the best ends a run or a save, or works only in a holiday event. **Start from scratch** adds the plain one, which is also the way to Minecraft's mobs and items. The button adds it at once for Tokio's Roblox games, which have none ready-made.
- `MINECRAFT_NAMES` (the mob and item lists) is in common so main can name overlay rows. The `minecraft-lists` skill regenerates them.
- `withEdition(action, edition)` moves ids with `idIn`; `PAIRS` holds the ones whose id and name both differ. To Bedrock it drops morph and unmorph steps and swaps each mod hazard for its stand-in in `JAVA_ONLY_HAZARDS`, keeping the step's other fields (the user's call).
- `MORPH_MOBS` leaves out `NOT_MOBS` (`src/common/util/games.ts`), and MCP refuses them for morph too.
- Test results show the last `RESULTS_SHOWN`, so an earlier failure shows only in `testSummary`.

## Real-game check

- Drive the built app (`drive-app`), `/connect` with **Require Encrypted WebSockets** on, run each step kind, a bad command and a burst, then leave the world and come back.
- For Java, run the mod's dev client (`./gradlew runClient` in `../tokio-game-mods/minecraft`), `/tokio connect`, and **Test** a Java action.
