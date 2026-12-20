---
paths:
  - "src/main/services/games/install*"
  - "src/main/services/games/modCatalog*"
  - "src/renderer/src/pages/Games/sections/ModInstallRow*"
---

# Mod installs

Tokio installs, updates and removes the Tokio game mods itself (`ModInstallService`, `services/games/install.ts`): each mod game's `version.dll` (`MOD_GAMES`, `.claude/rules/mods.md`) and Minecraft Java Edition's jar (`.claude/rules/minecraft-connection.md`), Minecraft included (the user's call). It mirrors the official overlays' catalog (`.claude/rules/overlays.md`, "Official overlays" and "Automatic updates").

## The catalog

- `mods.json` from `tokio-app/game-mods`' latest release (`MODS_CATALOG_URL`), which that repo's release workflow builds from all its releases, of every game: `{ mods: [{ game, version, url, size, sha256, tokio?, versions?, minecraft? }] }`. A field renamed or removed there needs `CatalogModSchema` and `parseModsCatalog` to read both.
- `parseModsCatalog` picks `versions`/`tokio` as `parseCatalog` does (it reuses `versionsOf`), drops entries that don't parse or whose `url` isn't under `MODS_RELEASES_PREFIX`, and leaves out, without counting them as dropped, a game this Tokio doesn't know (`MOD_INSTALL_GAMES`) and a game listed twice. Only that prefix is ever fetched (`downloadChecked`, shared with the overlays).
- Minecraft's `minecraft` is the jar's raw `depends.minecraft` from its `fabric.mod.json` (`~26.3`), compared as a string with the installed jar's. The UI and notices show it through `minecraftVersion` (`26.3`).
- The catalog never says where a file goes: `MOD_TARGETS` (Steam app id and exe per mod game) does, so a new mod game is its `MOD_GAMES` value plus one entry there (Ball Picker: Steam 5035380, `BallPicker.exe`).
- `getCatalog` keeps it `MODS_CATALOG_TTL_MS`, shares one fetch, and keeps no failure, as the overlays' does.

## On disk

- A mod game's folder: the one the streamer picked (`settings.modFolders[game]`) while it still holds the exe, else Steam's (`steamFolder` from `HKCU\Software\Valve\Steam` through `reg`, no native module; else `C:\Program Files (x86)\Steam`, then `libraryfolders.vdf` and `appmanifest_<id>.acf`). Mod games install only on Windows (`unsupported` elsewhere, and the page keeps the steps by hand). A picked folder without the exe is refused.
- Minecraft's mods folder is only ever the one the streamer picked; the dialog opens on the launcher's usual one (`suggestedFolder`) when it exists. `modFolders` is its own setting, not `settings.games`: `SET_GAMES_SETTINGS` replaces a game's whole object, so a switch would wipe a folder kept there.
- Tokio's `version.dll` carries `TokioMod/<game>/<version>`, a contract with the mod repo, which must end it with a NUL byte (`readModMarker` reads `x.y.z` plus a `-` pre-release from the bytes after it, and the linker puts other strings right after the marker). `readModMarker` reads the file (capped) for it: no marker for this game is another mod's DLL. Another game's Tokio DLL counts as another mod's.
- Tokio's jars are `tokio-*.jar` whose `fabric.mod.json` has id `tokio`; the newest gives the installed version and `depends.minecraft`.

## Installs and removes

- The page sends the game and the version it shows; main installs only that version of its own catalog (`gone` otherwise, and the reply's `MOD_INSTALLS` shows the new one). An update pass hands `install` the entry it judged.
- The download's size and SHA-256 are checked. A zip must hold `version.dll` alone (any other entry is refused, so no path can leave the folder), under `MAX_MOD_BYTES`, with this game's marker. A jar must be Tokio's.
- The file is written beside the target (`<target>.<uuid>.tmp`, flushed) and renamed over it, so the old one stays whole until the new one is in. Not `writeFileAtomic`: a locked target must be told apart from a temp file that can't be written.
- EBUSY, EPERM or EACCES on the rename or delete means the game holds the file (Windows can't replace or delete a loaded DLL): `locked`, "Close <game> and try again". A folder the user can't write to reads the same; that's accepted.
- Another mod's `version.dll` is replaced only with `replace` (the page's confirm). Remove deletes only Tokio's DLL (marker checked) or jars; `Tokio<Game>.ini` and the log stay.
- Minecraft: the new jar goes in, then Tokio's other jars leave, since two `tokio` jars stop Fabric from starting. If Minecraft holds an old one, the new jar is deleted again and it fails `locked`.
- `_lock(game)` runs one task at a time per game, so an update pass and a click can't swap the same file.
- The handlers (`INSTALL_MOD`, `REMOVE_MOD`, `PICK_MOD_FOLDER` in `events/pages/games.ts`) send `MOD_INSTALLS`, then `MOD_RESULT` with the game's id, failures included. `notify: false`: the row shows the failure under it (`role="alert"`).

## Automatic updates

- On by default (`settings.modUpdates.auto`, the user's call), switched in **Settings → Updates** (`SET_MOD_UPDATES`). `setAutoUpdate` runs `updateAll` on the app updater's timings, each pass in `track()`, as the overlays do; `LOAD_APP` starts it after the overlays'.
- Only installed mods update. A breaking version (`isBreaking`, `catalogState`'s rule) never installs by itself. Minecraft updates by itself only when the new entry's `minecraft` equals the installed jar's `depends.minecraft`; otherwise it waits. A `locked` game is skipped quietly until the next pass.
- `reportModUpdates` (`events/init.ts`) sends the notices, with keys of their own (`mod-update:<game>@<version>` once a day, `mod-update:failed`), and pushes `MOD_INSTALLS` after an update.

## MCP

Status only (the user's call): the `minecraft` and `playrooms` sections' `mod` (`modInfo` in `src/main/mcp/tools/games.ts`). The installs, removes, folder picks and `modUpdates` are on `.claude/rules/mcp.md`'s "Never exposed" list.

## Coupling

- The mod repo's release workflow writes `mods.json` and the marker; its zips hold `version.dll` alone. Change them with `CatalogModSchema`, `dllFromZip` and `readModMarker`.
- A new mod game's MCP section needs its `mod: await modInfo(handler, game)`.
- The website's install steps say Tokio installs the mod from Games, with the zip as the way by hand.
