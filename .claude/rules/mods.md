---
paths:
  - "src/main/services/games/mods*"
---

# Mod games' socket

Builds on `.claude/rules/games.md`. A mod game (`MOD_GAMES`) is driven by a Tokio mod made for it in `../tokio-game-mods`: a `version.dll` in the game's folder, which joins Tokio by itself. How a mod works inside its game is in that repo's `.claude/rules` and `native/<game>/README.md`.

## Connection

- `ModConnection` (`services/games/mods.ts`) is one `ws` server on `MODS_PORT` (`NOTE: DO NOT CHANGE`: the mods have it built in) for every mod game. It listens while any of them is on, with no host like Minecraft's, so a mod's `Address` setting can point at Tokio on another PC.
- `verifyClient` refuses an `Origin` (403), a path that isn't `/<game>` of a game that's on (404), and a client that doesn't offer `MOD_PROTOCOL` (400). The last check can't live in `handleProtocols`: `ws` never calls it for a client that offers no subprotocol.
- One socket per game. A new one replaces the old, closed 4000, and the mod doesn't reconnect after a 4000 until the game restarts, or two copies would take turns. Turning the game off closes it 1001. Close reasons stay English, since the mod logs them, and under 123 bytes.
- The mods' startup warning has its own key (`games:mods:listen`): Minecraft's has the same source and code, so with the default key one would hide the other.
- Where Windows' dynamic port range starts low (Hyper-V, WSL), 37893 can be reserved: listen fails with EACCES, not EADDRINUSE.

## Protocol

`tokio.mod.v1` is defined in `../tokio-game-mods/PROTOCOL.md`: change both together.

- `amount` goes only for an action with `amount: true` in `MOD_ACTIONS`: a count, or in its `unit`, up to its `max` (`MOD_STEP_MAX_AMOUNT` without one), which the Games page's field and MCP hold to. Every action id goes: a mod that doesn't know one answers `unknown_action`.
- `who` (the viewer's name) and `cause` (the gift's name, else the trigger's label) are for the game's own notice, on one line in plain letters (NFKC: 𝓐𝓷𝓪 is Ana), without the marks that turn text around, and cut to 50 and 60 characters. Emoji stay: a mod drops what its game's font can't draw.
- `waiting` is how many more of the same action Tokio still has to bring, from every action's backlog for that game (`_waiting`): the runs not sent yet, and the steps the game answered `busy`. A rain's count on the game's screen has them too (the user's call). What's on its way for the first time isn't in it: gifts that come together would each count the others, which the game has just taken. It comes only with an `amount`, and is left out at 0.
- `counts` is what an action brings ("Balls"), for a game that shows several on one counter: Playrooms' four rains and its burst, Quadrillion Carrots' rain and burst, and How to Fish's fish rain (the user's calls). Its `waiting` then has all of theirs. A `MOD_ACTIONS` entry names it by its locale key.
- `name` (the action's) and `text` (the same with its amount, what Test shows) are for the game to show too, in the app's language. An id Tokio doesn't list goes without them.
- Each code the mod answers has its text in `CODES`, and an unknown one counts as `failed`. `not_now` is final; `busy` means the game will take it soon. `detail` is English, capped at 1000 characters, and reaches only the log.
- A run sends all its steps at once, and the mod runs them in order. A step with no answer fails after 10 s, and the mod skips work that waited over 9 s, so a step Tokio gave up on never runs late.
- A step answered `busy` goes again every `MOD_RETRY_MS`, with no time limit, until the game takes it (`_sendModsUntilTaken`): one queue per action, and nothing dropped for a busy game (the user's call). Its action's next runs wait; other actions and the run's other steps don't. A pause, a switch or the action turned off stops it. Test keeps trying for `MOD_TEST_WAIT_MS`, then its result says busy: One Million Coins pauses when the streamer leaves its window to press it, unless its own **Allow background play** is on.
- `stop` ends what a mod still has to do of the steps it took, like the rest of a ball rain. It has no entry in `MOD_ACTIONS`: `ModConnection.stop` sends it to every game on a pause or a profile switch, and to an action's game when the action is turned off or removed (`setGames`), where it also ends what other actions started. Nobody waits for its answer, and a mod older than it answers `unknown_action` and goes on. A mod also stops by itself when its socket closes.
- Both sides cap a message at 64 KiB (`maxPayload` here, close 1009 in the mod).

## A new game or action

- A game: its `MOD_GAMES` value, `settings.games` key and default, its key in `GamesService.status()` (tsc asks for it), its `MOD_TARGETS` entry (Steam app id and exe, `services/games/install.ts`), `MOD_ACTIONS`, `MOD_DOCS_URLS` (its page on the website), locale names (`mods.games.<game>.*`), its `GameArt`, its two pictured actions in the screenshot script (`MOD_GAMES` in the `drive-app` skill's `scripts/screenshots.mjs`), and MCP's `<game>` section (`modSection`) and `<game>_overlay`.
- An action: its `MOD_ACTIONS` entry and locale names, the mod's catalog (`ACTIONS` in `native/<game>/src/game/mod.rs`, Playrooms' viewer effects in `effects.rs`) and a release of the mod, and its line in MCP's notes (`PLAYROOMS_ACTIONS`, `BALLPICKER_ACTIONS`, `PEAK_ACTIONS`, `ONE_MILLION_COINS_ACTIONS`, `SHRED_A_BILLION_ACTIONS`, `QUADRILLION_CARROTS_ACTIONS`, `DRINK_THE_OCEAN_ACTIONS` or `HOW_TO_FISH_ACTIONS` in `src/main/mcp/tools/games.ts`).
- Playrooms:
  - No action makes night or dusk fall: night comes only when the shift's clock runs out (the user's call), and `remove_time` stops 10 s short of the day's end.
  - Its viewer effects, the 15 the game made for its Twitch integration, are capped by the game: a `max` in `MOD_ACTIONS` mirrors `TwitchRules.MaxAmount`, so a change there needs both. The mod runs each at once, so Tokio's backlog is their only pacing.
  - The ball rains' and the burst's `max` mirror the mod's own limits (`balls.rs`): change both together. Without them, a rain of 1.8 million fell for the rest of a LIVE, and only closing the game ended it.
  - `holiday` marks what runs only in a run of the game's holiday event: the mod answers `not_now` otherwise (run anyway, the gold turn crashed the game), and the step picker says so. The flags mirror the mod's `holiday` effects (`native/playrooms/src/game/effects.rs`) and its golden rain check (`balls.rs`): change both together.
  - `creature_kill` runs the game's real death and is allowed in Hardcore, where it deletes the save (the user's call); MCP's notes ask first. One sent while the player is dying waits (`busy`) and kills again after the respawn (the user's call).
  - Its four tools have the four actions of Quadrillion Carrots' tools, and there's a tool jam, bare hands and a random tool (the user's call).
- Ball Picker's `rain_balls` has no `max` (the user's call: it's up to the streamer). The balls are real and stay in the save. Its three tools and its cart have the four actions of Quadrillion Carrots' tools.
- PEAK's statuses are percent of its stamina bar, `max` 100. Its creatures and items stop at 10, since each is a network object of the lobby. `trip` comes first in the list: a new action starts on it, and 1 % of a status shows nothing in the game.
- Shred a Billion's `bills`, `bills_back`, `money_rain` and `avalanche` have no `max` (the user's call), and its three tools, its jetpack and its drones have the four actions of Quadrillion Carrots' tools.
- Quadrillion Carrots' amounts have no `max` either, but `robbery`'s percent (the user's call). Each of its tools has four actions: on and off until the save is loaded again, lent and taken for some seconds.
- Drink the Ocean's amounts have no `max` but the three shares (`sea_up`, `drink_or_lose`, `robbery`). Its `kraken` takes no amount on purpose (the user's call: always the whole show). Its main menu answers `busy` like any menu, so what comes while it's open waits until the streamer plays.
- How to Fish's amounts have no `max` but the shares of a whole (`robbery`, health, hunger and a boss's health). It gives (`_give`, for good) and lends (`_lend`) things instead of turning tools on and off: a lent one the player drops isn't brought back, and another gift only adds seconds (the user's call). Most of its actions need the streamer to host or play alone: the mod answers a guest `not_now`.
- One Million Coins' `coins` and `coins_back` have no `max` either. The vault holds a million coins, so that many bank all of it but the last one, which the player delivers. The three tools a player can earn have the same four actions; the other 13 are in the game's files, but it never gives them, so they're only lent (the user's call).

## Real-game check

- Build the mod (`../tokio-game-mods/AGENTS.md`), put `version.dll` next to the game's exe with the game closed (Windows keeps the DLL in use while it runs), start playing (a shift in Playrooms), turn the game on in **Games** and Test each action. The mod logs to `Tokio<Game>.log` next to the exe.
