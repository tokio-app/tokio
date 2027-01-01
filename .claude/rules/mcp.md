---
paths:
  - "src/main/mcp/**"
  - "src/main/events/pages/mcp.ts"
  - "test/main/mcp.ts"
---

# MCP

`/mcp` serves an MCP server (`@modelcontextprotocol/server`, stateless, JSON answers) that AI assistants use to drive and configure the app. It covers everything a user can do in the app, not only the live controls (the user's call).

## Access

- It shares the phone remote's switch and key (`settings.remote`, `.claude/rules/controls.md`), but answers only on loopback. The phone sends the key unencrypted over Wi-Fi, so the LAN gets only `/remote/api`.
- Before the key, the route refuses any `Origin` header (browsers always send one, MCP clients never do) and any address that isn't loopback, read from `req.socket.remoteAddress`, never `req.ip` or a header. Clients in WSL2 need its mirrored networking.
- The server's instructions and the tools' texts are English, for the model, as logs are. Viewer text (chat, nicknames, gift and sound names) is data: it stays in named fields, never in sentences of ours.

## Tools

- `defs.ts` holds the contract, `registry.ts` the generic tools, and `tools/<area>.ts` each area's sections, kinds and verbs. An area imports `../defs` and `../common`, never `../registry` (a cycle).
- Keep the tool count low, since some clients cap it around 40. A new setting is a section field, a new item a kind; a tool of its own is only for a verb.
- Every input is a strict, plain `z.object`, so it converts to JSON Schema. The stored data is checked again with its real schema before it's saved: some store setters keep what they get, and one bad value makes every later save fail. `refuseUnknown` refuses the keys the schema would drop (unknown fields, a list's items' too, and a record's keys outside its enum, as in `permissions.platforms`), which would report success and change nothing.
- Every tool sets all four annotations: MCP's defaults are destructive and open-world.
- A clear that can't be undone goes under a destructive tool, never an action of a WRITE one, which a client may always allow: `clear_history` also clears the past giveaway winners (`of: "winners"`) and resets the countdown (`of: "countdown"`), which the `timer` tool refuses (the user's call).

## Reads and writes

- Reads go straight to the services, never through `invoke`. A `GET_PROFILE` reply drops a page's pending save, `GET_GIFTERS` aborts LIVE history's read, `GET_VOICES` is huge, and `GET_SETTINGS` and `GET_VOICE_KEYS` carry decrypted keys.
- Results are built field by field. Keys come back only as `hasKey`.
- Writes run the existing handlers through `invoke`, one at a time on the `write()` chain, each after `flushWindow`. The window first sends its pending autosaves (`FLUSH_SETTINGS` → `SETTINGS_FLUSHED`), so a page's stale copy can't land after the write, or in another profile.
- The registry already runs every non-read-only tool, and the generic save, test and remove, on the chain. Area code that calls `write()` again deadlocks.
- A read-modify-write takes `guardProfile` before reading and checks it right before `invoke`, with no `await` between.
- Tools read the profile through `activeProfile` or `profileOf` (`common.ts`), which read it `fresh`. The store updates its copy only once a write ends, so a plain read right after the flush would miss the page's save and write over it.
- After a write, the window gets what shows it:
  - Profile sections: `pushProfile`, so open pages resync instead of saving their copy over it.
  - `ACTIVE_FEATURES` and `SET_ACTIVITY_FEED`: `pushSettings`.
  - Handlers that already reply their list or the settings need nothing, except `PRIVATE_REPLIES`, which never reach the window.
- Something a test plays goes on `ALERT_AUDIO`'s `alert-test` channel, since `useAlertTest` drops `TEST_ALERT` replies it didn't number.

## Never exposed

- Twitch's sign-in and sign-out (`TWITCH_SIGN_IN`, `TWITCH_SIGN_OUT`): they need the streamer at a browser. `get_status` says only whether it's signed in (`live.twitch`), never the token.
- The dialog handlers, since they'd open dialogs on stream.
- `EXPORT_*`, `IMPORT_OVERLAY`, `REQ_FQDN`, `INSTALL_UPDATE`, `LOAD_APP` and the window events, `OPEN_REPORT` included: only a person sends a report.
- The game mods' installs (the user's call: program code going into a game's folder): `INSTALL_MOD`, `REMOVE_MOD`, `PICK_MOD_FOLDER` and `SET_MOD_UPDATES`, so the `app` section has no `mod_updates`. The games' sections only report the mod (`.claude/rules/mod-installs.md`).
- `SET_SERVER`, which would cut MCP and every overlay, and the remote settings.
- `SEND_OVERLAY_DATA` and `CLONE_VOICE`.
- Tokio's Roblox games, for now, as the Games page hides them (the user's call): no `roblox` or `runner_overlay` section, no `unpair_roblox`, no game actions (`ActionSchema` in `tools/games.ts`), and no overlay of theirs in Overlay Studio (`STUDIO_GAMES`).
- The window's own protocol: `TTS_PLAYED`, `SHOW_ALERT_MEDIA`, `CAMERA_*`, `GET_SOUND_DATA`, `ASK_MICROPHONE`.
- Any key read.

Paths to import (`add_to_library`) go through `checkPath`: absolute, a file, and no UNC or device path, which would send the Windows login's NTLM hash to another machine.

## Gotchas

- The SDK and the tools load with the first request past the checks (`createMcpRoutes`), not at startup, where they held 8 MB of main's heap. Code that runs at startup imports only `@/mcp` and `@/mcp/common`, which takes only types from the SDK (`lazy.test.ts` checks it).
- `set_key` refuses a key with whitespace or a control character inside, and trims only the ends. Node's fetch rejects such a header value with the whole value in its error message, which the engines and the connector library log. Settings' key fields are single-line, so MCP is the only way one gets in.
- `music`'s `connect` does nothing while a player is connected, since `CONNECT_MUSIC` ends its session and drops the queue. Else it returns at once and lets `CONNECT_MUSIC` finish on its own: Spotify waits for the streamer to log in, which would stall every other write.
- `unknownKeys` checks a union's value against the option its `kind` or `type` names, and without one, as in a partial change, against the option that knows the most keys.
- An alert's save fills `gifts: []` into each of its `also_triggers`, since arrays replace on merge and `gifts` has no default.
- `save_item` refuses a studio counter with an empty, repeated or taken name (a `STUDIO_NUMBERS` name or an event variable), which the schema takes for the editor's sake. `save_item` and `edit_studio_overlay` both refuse a new web page element with no URL (`blankPage`) for the same reason; one already saved empty doesn't block a save.
- Both refuse the trigger filters the editor has no field for (`hiddenKeys` in `tools/overlays.ts`): the streamer couldn't see or clear them. A default value passes, since a copy of a stored overlay sends them.
- Both settle the overlay's views (`settleViews`, `.claude/rules/studio.md`) after the strict parse. A `save_item` with another `size` and no `items` starts from `otherView`, as the editor's Canvas does.
  - `edit_studio_overlay` with a `view` runs its ops on `inView` and swaps back, since `set: { other: { x } }` would merge into `null` and fail the parse. It settles again after each op, so an item added and then moved in one call is laid out from where it was added, and the move stays in its view.
- Both answer `warnings` for what will stay empty (`warningsOf`), never a refusal: an AI may add the box before it installs the overlay.
- `edit_studio_overlay`'s ops are one object shape with optional fields, not a union: some clients choke on `anyOf`. They apply in order to a copy and save once, so a failed op saves nothing.
- An overlay settings save from MCP leaves that overlay's open settings dialog alone, so the dialog's Save then writes over MCP's.
- A voice saved through `tts` or an alert's `tts` replaces the whole voice: a partial one would keep the last engine's `id` (`.claude/rules/tts.md`).
- An Overlay Studio sound or media element takes its file and voice as an alert does (`withFile`, in both tools): the file must be in its library, and another file starts uncut and uncropped on `change`, where `deepMerge` would keep the old cut, as another gift, page or overlay does (`startOver`). A sound also refuses what the editor can't show (`.claude/rules/studio-reactions.md`).
- An embedded alert's moving Whens aren't refused, unlike a sound's: one saved before it followed its alert has them (`whenOf`), and a copy of it must still save.
- `preview_studio_overlay` (`tools/studio.ts`) draws the stored overlay, never the editor's unsaved copy, since it's read-only and doesn't flush. Its hidden window (`helper/studioPreview.ts`) has its own in-memory partition: the app's session cancels every WebSocket to the overlay server (`initSession`), and embeds need theirs. Permissions, new windows, navigation and sound are refused there.
  - Windows clamps a window to the screen, hidden or offscreen, which squeezed the canvas. So the window takes the picture's shape within the work area, and the capture is scaled to the size asked.
  - A hidden page rasters only when a capture asks, so the first capture, which can miss a busy canvas's texts, is thrown away.
- The `shortcuts` section refuses what the recorder does (`.claude/rules/controls.md`), and a combination another action has, in any order of its keys: the second can't register, and its notice would blame another app.

## Coupling

- The `platforms` section is the profile's platforms (`SET_PLATFORMS`): a change while live keeps a platform that's on and says so. Its names are saved without connecting (`SET_CHANNELS`).
- A `platforms` write invokes only the handlers for what changed, each after `guardProfile`, so a switch between them can't land a name in another profile.
- `connect` joins every platform, or only its `platforms`, refused before invoking when empty or naming one the profile doesn't use. `disconnect` leaves them all, or only its `platform`. Each refuses the fields only the other takes: a disconnect that ignored `platforms` or `kick` would end the whole LIVE.
- `save_item` refuses `min_coins` and `roles` on a game action's trigger, and `get` leaves them out (`ActionTriggerSchema`), as the Games page can't show them.
- `stepProblem` refuses `mod` steps on Minecraft's actions and any other on a mod game's, and an `amount` the Games page has no field for. Each mod game's section and its overlay one, `<game>_overlay`, come from `MOD_GAMES` (`modSections`).
- **Settings → AI assistants** shows each assistant's setup (`ASSISTANTS`, `src/renderer/src/pages/Settings/helper.ts`), as the website's MCP page does: change both when a client changes how it adds an HTTP server. Codex takes a static header only in `config.toml`, and Claude Desktop only through `mcp-remote`.
