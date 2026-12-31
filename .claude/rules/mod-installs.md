---
paths:
  - "src/main/services/games/install*"
  - "src/main/services/games/modCatalog*"
  - "src/renderer/src/pages/Games/sections/ModInstallRow*"
---

# Mod installs

Tokio installs, updates and removes the Tokio game mods itself (`ModInstallService`, `services/games/install.ts`): each mod game's `version.dll` (`MOD_GAMES`, `.claude/rules/mods.md`) and Minecraft Java Edition's jar, Minecraft included (the user's call). It mirrors the official overlays' catalog (`.claude/rules/overlays.md`, "Official overlays" and "Automatic updates"): both extend `CatalogService` (`services/shared/catalogService.ts`).

## The catalog

- `mods.json` from `tokio-app/game-mods`' latest release (`MODS_CATALOG_URL`), which that repo's release workflow builds with each game's newest release: `{ mods: [{ game, version, url, size, sha256, tokio?, versions?, minecraft? }] }`. A field renamed or removed there needs `CatalogModSchema` and `parseModsCatalog` to read both.
- `parseModsCatalog` picks `versions`/`tokio` as `parseCatalog` does. It drops entries that don't parse or whose `url` isn't under `MODS_RELEASES_PREFIX`, the only prefix ever fetched, and leaves out, without counting it as dropped, a game this Tokio doesn't know.
- Minecraft's `minecraft` is the jar's raw `depends.minecraft` from its `fabric.mod.json` (`~26.3`), compared as a string with the installed jar's. The UI and notices show it through `minecraftVersion` (`26.3`).
- The catalog never says where a file goes: `MOD_TARGETS` does (Steam app id, exe, and the `subfolder` of an exe deeper than Steam's folder).

## On disk

- A mod game's folder is the one the streamer picked (`settings.modFolders[game]`) while it still holds the exe, else Steam's, found through the registry with `reg`, so no native module. Mod games install only on Windows.
- Minecraft's mods folder is only ever the one the streamer picked; the dialog opens on the launcher's usual one (`suggestedFolder`).
- `picked` turns Steam's own folder, the one **Browse local files** opens, into the `subfolder` with the exe, which is what's saved.
- `statuses` leaves out a game whose files can't be read, so one blocked file hides that game's row alone: the page shows its steps by hand.
- `modFolders` is its own setting, not in `settings.games`: `SET_GAMES_SETTINGS` replaces a game's whole object, so a switch would wipe a folder kept there.
- Tokio's `version.dll` carries `TokioMod/<game>/<version>`, a contract with the mod repo, which must end it with a NUL byte: `readModMarker` reads `x.y.z` plus a `-` pre-release from the bytes after it, and the linker puts other strings right there. A DLL without this game's marker is another mod's, another game's Tokio DLL included.
- Tokio's jars are `tokio-*.jar` whose `fabric.mod.json` has id `tokio`; the newest gives the installed version and `depends.minecraft`.

## Installs and removes

- The page sends the game and the version it shows; main installs only that version of its own catalog (`gone` otherwise).
- The download's size and SHA-256 are checked. A zip must hold `version.dll` alone (a contract with the mod repo; any other entry is refused, so no path can leave the folder), with this game's marker. A jar must be Tokio's.
- The file is written beside the target and renamed over it, so the old one stays whole until the new one is in. Not `writeFileAtomic`: a locked target must be told apart from a temp file that can't be written.
- EBUSY, EPERM or EACCES on the rename or delete means the game holds the file (Windows can't replace or delete a loaded DLL): `locked`, "Close <game> and try again". A folder the user can't write to reads the same; that's accepted.
- Another mod's `version.dll` is replaced only with `replace` (the page's confirm). Remove deletes only Tokio's DLL or jars; `Tokio<Game>.ini` and the log stay.
- Minecraft: the new jar goes in, then Tokio's other jars leave, since two `tokio` jars stop Fabric from starting. If Minecraft holds an old one, the new jar is deleted again and it fails `locked`.

## Automatic updates

- On by default (`settings.modUpdates.auto`, the user's call), switched in **Settings → Updates**, on the overlays' timings.
- Only installed mods update. A breaking version (`isBreaking`) never installs by itself. Minecraft updates by itself only when the new entry's `minecraft` equals the installed jar's `depends.minecraft`; otherwise it waits. A `locked` game is skipped quietly until the next pass.

## Elsewhere

- MCP only reports each mod's status (`modInfo`), as `.claude/rules/mcp.md`'s "Never exposed" says.
- The website's install steps say Tokio installs the mod from **Games**, with the zip or the jar as the way by hand.
