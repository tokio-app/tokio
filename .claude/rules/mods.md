---
paths:
  - "src/main/services/games/mods*"
---

# Mod games' socket

Builds on `.claude/rules/games.md`. A mod game (`MOD_GAMES`) is driven by a Tokio mod made for it in `../tokio-game-mods`: a `version.dll` in the game's folder, which joins Tokio by itself. How a mod works inside its game is in that repo's `.claude/rules` and `native/<game>/README.md`.

## Connection

- `ModConnection` (`services/games/mods.ts`) is one `ws` server on `MODS_PORT` (`NOTE: DO NOT CHANGE`: the mods have it built in) for every mod game. It listens while any of them is on, on every interface: a mod's `Address` setting can point at Tokio on another PC.
- `verifyClient` refuses an `Origin` (403), a path that isn't `/<game>` of a game that's on (404), and a client that doesn't offer `MOD_PROTOCOL` (400). The last check can't live in `handleProtocols`: `ws` never calls it for a client that offers no subprotocol.
- One socket per game. A new one replaces the old, closed 4000, and the mod doesn't reconnect after a 4000 until the game restarts, or two copies would take turns. Turning the game off closes it 1001. Close reasons stay English, since the mod logs them, and under 123 bytes.
- The mods' startup warning has its own key (`games:mods:listen`): Minecraft's has the same source and code, so with the default key one would hide the other.
- Where Windows' dynamic port range starts low (Hyper-V, WSL), 37893 can be reserved: listen fails with EACCES, not EADDRINUSE.

## Protocol

`tokio.mod.v1` is defined in `../tokio-game-mods/PROTOCOL.md`: change both together.

- `amount` goes only for an action with `amount: true` in `MOD_ACTIONS`: a count, or in its `unit`, up to its `max` (`MOD_STEP_MAX_AMOUNT` without one), which the Games page's field and MCP hold to. Every action id goes: a mod that doesn't know one answers `unknown_action`.
- `who` (the viewer's name) and `cause` (the gift's name, else the trigger's label) are for the game's own notice: one line, in plain letters (NFKC), without the marks that turn text around, cut to 50 and 60 characters. Emoji stay: a mod drops what its game's font can't draw.
- `waiting` is how many more of the same action Tokio still has for the game (`_waiting`): the runs not sent yet, and the steps it answered `busy`. The game's own count of a rain has them too (the user's call). What's on its way for the first time isn't in it, or gifts that come together would each count the others. It comes only with an `amount`, and not at 0.
- `counts` is what an action brings ("Balls"), for the one counter a game's screen has for all with the same (the user's calls). Its `waiting` then has all of theirs.
- `name` (the action's) and `text` (with its amount) are for the game to show too, in the app's language. An id Tokio doesn't list goes without them.
- Each code the mod answers has its text in `CODES`, and an unknown one counts as `failed`. `not_now` is final; `busy` means the game will take it soon. `detail` is English, capped at 1000 characters, and reaches only the log.
- A run sends all its steps at once, and the mod runs them in order. A step with no answer fails after 10 s, and the mod skips work that waited over 9 s, so a step Tokio gave up on never runs late.
- A step answered `busy` goes again every `MOD_RETRY_MS`, with no time limit, until the game takes it (`_sendModsUntilTaken`): one queue per action, and nothing dropped for a busy game (the user's call). Its action's next runs wait; other actions and the run's other steps don't. A pause, a switch or the action turned off stops it. Test keeps trying for `MOD_TEST_WAIT_MS`: a game may pause when the streamer leaves its window to press it.
- `stop`, which `MOD_ACTIONS` doesn't list, ends the rest of the steps a mod took, like a ball rain's. It goes to every game on a pause or a profile switch, and to an action's game when the action is turned off or removed (`setGames`), where it also ends what other actions started. A mod also stops by itself when its socket closes, and one older than `stop` goes on.
- Both sides cap a message at 64 KiB (`maxPayload` here, close 1009 in the mod).

## A new game or action

- A game: its `MOD_GAMES` value, `settings.games` key and default, its key in `GamesService.status()` (tsc asks for it), its `MOD_TARGETS` entry (Steam app id and exe, `services/games/install.ts`), `MOD_ACTIONS`, its best and its groups in **Add action** (`src/renderer/src/pages/Games/ready.ts`), `MOD_DOCS_URLS` (its page on the website), locale names (`mods.games.<game>.*`), its `GameArt`, its two pictured actions in the screenshot script (`MOD_GAMES` in the `drive-app` skill's `scripts/screenshots.mjs`), and MCP's `<game>` section (`modSection`) and `<game>_overlay`.
- An action: its `MOD_ACTIONS` entry, where its place says which group of **Add action** it's in, its locale names, its picture (`.claude/rules/games-overlay.md`), an amount to start from (`STARTS`) where its unit's doesn't fit, the mod's catalog (`ACTIONS` in `native/<game>/src/game/mod.rs`, Playrooms' viewer effects in `effects.rs`) and a release of the mod, and its line in MCP's notes (the game's `*_ACTIONS` in `src/main/mcp/tools/games.ts`).
- An amount has no `max` (the user's call: it's up to the streamer) but where something real stops it: a share of a whole at 100, PEAK's creatures and items at 10, each a network object of the lobby, and Playrooms' at its own caps (below).
- Each tool has four actions: on and off until the save is loaded again, lent and taken for some seconds (the user's call). The 13 of One Million Coins that the game never gives are only lent.
- Playrooms:
  - No action makes night or dusk fall: night comes only when the shift's clock runs out (the user's call), and `remove_time` stops 10 s short of the day's end.
  - Its viewer effects, the 15 the game made for its Twitch integration, are capped by the game: a `max` in `MOD_ACTIONS` mirrors `TwitchRules.MaxAmount`, so a change there needs both. The mod runs each at once, so Tokio's backlog is their only pacing.
  - The ball rains' and the burst's `max` mirror the mod's own limits (`balls.rs`): change both together. Without them, a rain of 1.8 million fell for the rest of a LIVE, and only closing the game ended it.
  - `holiday` marks what runs only in a run of the game's holiday event: the mod answers `not_now` otherwise (run anyway, the gold turn crashed the game), and the step picker says so. The flags mirror the mod's `holiday` effects (`native/playrooms/src/game/effects.rs`) and its golden rain check (`balls.rs`): change both together.
  - `creature_kill` runs the game's real death and is allowed in Hardcore, where it deletes the save (the user's call); MCP's notes ask first. One sent while the player is dying waits (`busy`) and kills again after the respawn (the user's call).
- PEAK's `trip` comes first in the list: a new action starts on it, and 1 % of a status shows nothing in the game.
- Drink the Ocean's `kraken` takes no amount: always the whole show (the user's call). Its main menu answers `busy` like any menu, so what comes while it's open waits until the streamer plays.
- How to Fish gives things for good (`_give`) or lends them (`_lend`). A lent one the player drops isn't brought back, and another gift only adds seconds (the user's call). It answers a guest `not_now` to what its host decides.

## Real-game check

- Build the mod (`../tokio-game-mods/AGENTS.md`), put `version.dll` next to the game's exe with the game closed (Windows keeps the DLL in use while it runs), start playing (a shift in Playrooms), turn the game on in **Games** and Test each action. The mod logs to `Tokio<Game>.log` next to the exe.
