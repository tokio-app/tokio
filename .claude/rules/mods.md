---
paths:
  - "src/main/services/games/mods*"
---

# Mod games' socket

Builds on `.claude/rules/games.md`. A mod game (`MOD_GAMES`) is driven by a Tokio mod made for it in `tokio-app/game-mods` (`../tokio-game-mods`, with its own `AGENTS.md`): a file in the game's folder (`version.dll`, a native DLL), which joins Tokio by itself. Tokio installs and updates it from the game's page (`.claude/rules/mod-installs.md`).

## Connection

- `ModConnection` (`services/games/mods.ts`) is one `ws` server on `MODS_PORT` (`NOTE: DO NOT CHANGE`: the mods have it built in) for every mod game. It listens while any of them is on, with no host like Minecraft's, so a mod's `Address` setting can point at Tokio on another PC.
- `verifyClient` refuses an `Origin` (403), a path that isn't `/<game>` of a game that's on (404), and a client that doesn't offer `MOD_PROTOCOL` (400). The last check can't live in `handleProtocols`: `ws` never calls it for a client that offers no subprotocol.
- One socket per game. A new one replaces the old, closed 4000 "Another copy of the game connected to Tokio.", and the mod doesn't reconnect after a 4000 until the game restarts, or two copies would take turns. Turning the game off closes it 1001 "<Game> was turned off in Tokio." without waiting for the close handshake. Close reasons stay English, since the mod logs them, and under 123 bytes.
- Each game's status: off, waiting, connected, or error when the port can't be listened on (Minecraft's port texts, which name no game). `configure` gives false when Minecraft's port or the mods' failed, and `registerGames` (`src/main/events/init.ts`) reads `status()` to tell which. The mods' warning has its own key (`games:mods:listen`), since `report()` dedupes by code.
- Where Windows' dynamic port range starts low (Hyper-V, WSL), 37893 can be reserved: listen fails with EACCES, not EADDRINUSE.

## Protocol

`tokio.mod.v1` is defined in `../tokio-game-mods/PROTOCOL.md`: change both together.

- Tokio sends `{ id, action, amount?, who?, cause? }` per step. `amount` goes only for an action with `amount: true` in `MOD_ACTIONS`: a count, or in its `unit` (`seconds`, `euros`, `dollars`, `percent`), up to its `max` (`MOD_STEP_MAX_AMOUNT` without one; the Games page's field and MCP hold to it). Every action id goes: a mod that doesn't know one answers `unknown_action`.
- `who` is the viewer's display name (username, else handle) and `cause` the gift's name, else the trigger's label in the app's language (`modViewer` in `services/games/index.ts`). `ModConnection.send` trims them, cuts them to 50 and 60 characters and leaves them out when empty. Test sends the sample's.
- The mod answers `{ id, ok, code?, detail? }`. Each code has its `main.mods.*` key (`CODES`: `not_in_game`, `unknown_action`, `bad_amount`, `failed`, `not_now` when the game can't do it there, and `busy` when it will soon), and an unknown one counts as `failed`. `detail` is English, capped at 1000 characters, and reaches only the log, through `GameError.detail` when the notice goes out; Test results drop it.
- A run sends all its steps at once: the socket keeps their order and the mod runs them in order on the game's main thread. A step with no answer fails after 10 s (`main.mods.noAnswer`), and the mod skips work that waited over 9 s, so a step Tokio gave up on never runs late. A socket that closes fails its pending steps as `dropped`.
- A step answered `busy` (a scare playing, the player dying, the next shift loading) goes again every `MOD_RETRY_MS`, with no time limit, until the game takes it (`_sendModsUntilTaken`): one queue per action, and nothing dropped for a busy game (the user's call). Its action's next runs wait; other actions and the run's other steps don't. A pause, a switch or the action turned off stops it, leaving out what never ran; a game that left answers the next try as not connected. Test sends once, so its result can say busy.
- Both sides cap a message at 64 KiB (`maxPayload` here, close 1009 in the mod).
- A step's `CommandResult.command` is `modStepName`: the action's name in the language, with `×N` for an amount over 1 (` 60 s`, ` 500 €`, ` $500`, ` 50 %` in an action's unit), or the raw id of an action Tokio doesn't list.

## Playrooms' day

- Night comes only when the shift's clock runs out, on the computer and the HUD alike (the user's call): there's no action that makes night or dusk fall, and `remove_time` stops 10 s short of the day's end. At night, removing time still brings the morning sooner.

## A new game or action

- A game: its `MOD_GAMES` value, `settings.games` key and default, its key in `GamesService.status()` (tsc asks for it), its `MOD_TARGETS` entry (Steam app id and exe, `services/games/install.ts`), `MOD_ACTIONS`, `MOD_DOCS_URLS` (an anchor on the website's games page), locale names (`mods.games.<game>.*`), its `GameArt`, and MCP's `<game>` section (with its `mod`) and `<game>_overlay`.
- Playrooms' viewer effects (`robots`, `robot_strike`, `bag_hole`, `gold_turn`, `money_give`, `money_take`, `lights_out`, `fake_closing`, `vent_scare`, `noise`, `cage`, `gingerbread_swarm`, `gift_drop`, `elves`, `scare_elves`: the 15 the game made for its Twitch integration) are the game's own: it caps their amounts and announces each with `who`. Its queue runs them only during its holiday event, so the mod runs each at once, and answers `busy` while the game is busy (death, loading, the day changing) or the game says Retry or Defer: Tokio's backlog is their only pacing. Tokio's `max` mirrors the game's caps (`TwitchRules.MaxAmount` in the mod): a change there needs both. The holiday event's ones, and `rain_golden`, run only in a run of that event: the mod answers `not_now` otherwise (run anyway, the gold turn crashed the game), and their `holiday` flag makes the step picker say so. The flags mirror the mod's `holiday` effects (`native/playrooms/src/game/effects.rs`) and its golden rain check (`balls.rs`): change both together.
- Playrooms' `creature_kill` runs the game's real death and is allowed in Hardcore, where it deletes the save (the user's call); MCP's notes ask first. One sent while the player is dying waits (`busy`) and kills again after the respawn (the user's call).
- An action: its `MOD_ACTIONS` entry and locale names, the mod's catalog (Playrooms': `ACTIONS` in `native/playrooms/src/game/mod.rs`, the viewer effects in `effects.rs`) and a release of the mod, and its line in MCP's notes (`PLAYROOMS_ACTIONS` or `BALLPICKER_ACTIONS` in `src/main/mcp/tools/games.ts`).
- Ball Picker's `rain_balls` has no `max` (the user's call: it's up to the streamer). The balls are real and stay in the save; `../tokio-game-mods/native/ballpicker/README.md` says where they come from.

## Real-game check

- Build the mod (`../tokio-game-mods/AGENTS.md`), put `version.dll` next to `Playrooms.exe` with the game closed (Windows keeps the DLL in use while it runs), start a shift, turn Playrooms on in **Games** and Test each action. The mod logs to `TokioPlayrooms.log` next to the exe.
- After a change to the mod's jumpscare, run it several times and check that the screen comes back and the player can move: the game picks its creep variant at random, and only that one cuts to black whatever the mod's flags say.
