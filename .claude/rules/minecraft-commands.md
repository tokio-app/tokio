---
paths:
  - "src/main/services/games/commands*"
  - "src/common/games/enchantments*"
---

# Minecraft commands

Builds on `.claude/rules/games.md`.

## Commands

- **Chicken Jockey** (`chicken_jockey`) is Tokio's own mob, which `withJockey` adds to `MINECRAFT_NAMES`. The mod's tests check its Java forms, with and without a name.
- On Java the mod keeps every mob Tokio spawns, passengers included, from burning in daylight, and sets hostiles on the player after a 1-second grace (`GRACE_TICKS` in the mod's `Spawned`, the user's call): they spawn at the player's feet, and a crowd's first hits could kill at once. Bedrock has no grace: no command holds a mob back.
- On Java what Tokio's commands make reaches the host alone (the user's call; "Only the host" in the mod repo's `minecraft.md` rule): it touches no other player in a LAN world, and only the host sees the meteors, lasers and a super laser's night. An Evoker's vexes (spawned after the command, untagged) and a Ravager's roar escape it. On Bedrock everything reaches whoever is near.
- A Spawn mob step's mobs, and the Charged creeper's, come `SPAWN_GAP_MS` (250 ms) apart (`spaced`, the user's request): 100 take about 25 s, which holds the action's next run and Test. Lightning and evoker fangs still strike at once.
- **Bedrock** mobs (`bedrockMob`), checked against bedrock-samples' `mojang-commands.json` and `behavior_pack/entities`. What follows a summon targets `@e[type=<mob>,r=2,c=1]`, the one just summoned, before it moves:
  - A jockey summons a baby zombie, then `ride … summon_ride chicken no_ride_change minecraft:spawn_adult`. Summoning the rider leaves nearby chickens alone; `spawn_adult` because a baby chicken has no seat (`rideable` is in `chicken_adult`, for `baby_undead` only).
  - `DAYLIGHT_BURNERS` (mobs with `minecraft:burns_in_daylight`, minus the fire-immune magma cube; the jockey's zombie counts) get infinite hidden fire resistance.
  - `ANGER_EVENTS` are spawn events that set a neutral mob on the player. Only the cave spider's `minecraft:become_angry` adds a player target: the zombie pigman's and enderman's anger has none until hit, the spider's `become_hostile` ends in daylight, piglins and brutes already attack. A spawn event replaces `minecraft:entity_spawned`, so it's no use where that sets the mob up (the zombie pigman's adult group).
- `commandValue` strips what would let a nickname inject NBT or selectors, or name every score holder (`*`, which stripping alone makes of `[*]`). A spawn name goes through it whole, then `JSON.stringify`. The command step's template is the user's own and isn't escaped.
- `GameStepsSchema` drops saved creeper's hiss steps and makes the removed armor-set helps netherite, since a profile that fails to load can't be used and a rebuilt store replaces such a Default profile.

## Hazards and helps

Checked against Java 26.3's command tree, registries and decompiled commands (Vineflower: `FillCommand`, `SetBlockCommand`, `BlockPosArgument`, `TeleportCommand`, `ClearInventoryCommands`), and Bedrock's `mojang-commands.json` and `en_US.lang`. The Java forms run in the mod's `CommandRunnerTest`, each twice in a row.

- Only `REPEATED_HAZARDS` repeat by the amount; the rest run once (the user's call for TNT). `COUNTED_HAZARDS`, those plus the meteor, show the amount in the editor and the overlay's name.
- **The mod's own commands** (`JAVA_ONLY_STEPS` and `JAVA_ONLY_HAZARDS`, their forms in the mod's `PROTOCOL.md`) take no slash and do nothing on Bedrock: the meteors, the three lasers, **Turn into mob** (`morph`, by default until turned back, the user's call) and **Back to normal** (`unmorph`).
- While a timed morph runs, the mod makes new ones wait their turn and an unmorph drops them; a death keeps the morph for the respawn, its time held while dead (the user's calls).
- **Fuse:** Java's `fuse` takes any, in ticks. Bedrock's TNT burns 4 s, or 0.5–2 s at random with its `from_explosion` event, used at 2 s or less. The page says so on Bedrock actions.
- **Anvil:** a `setblock … keep` in the air, since Bedrock can't summon a falling block. It fails with no room, and stays in the world. Java 26.3 schedules a setblock'd anvil's fall unless the mode is `strict`.
- **Launch:** `launchPlan` plays Java's physics (speed eases toward 0.05 × level by a fifth a tick, 2% drag, gravity 0.08 after the push) to find the weakest levitation level that gets there in time, up to `MAX_LEVEL` (amplifier 255, sent as a VarInt), and when to stop. Bedrock's levitation may differ.
  - The stop is a `teleport ~ ~ ~`: it zeroes the climb's speed (`TeleportCommand` sends no `DELTA` relatives), so the fall starts at the top.
  - It's never before the push ends, which would lift the player again. Past the top level's reach (about 190 blocks in 1 s) the climb coasts and stops when it gets there.
  - `clearUp` first empties the 3×3 column overhead. Air fills drop nothing and take bedrock too, so under the Nether's roof the player goes through it: neither edition's `fill` filter can leave a block out.
  - A fill with a corner past the world's top fails whole, and Tokio doesn't know the player's height. So the column goes in pieces of `SHAFT_ROWS` rows, and only those up there fail (2 failures each).
- **`sureFill`:** both editions refuse a fill that changes nothing (under open sky, over a trap already there). So a `structure_void` goes first on a cell the fill writes, set back to air before a keep fill, which writes only air. The cell is on the farthest row, so a fill out of the world fails with its marker and leaves none. The lava lake needs none: its fill turns the player's obsidian island to lava too, so a lake already there still changes.
- **Honey trap:** honey can't fill the player's cells as the cobwebs do (they'd choke), so its floor slows them and stops jumps.
- **Hole below** starts at the feet's row (slabs, carpets) and is 3×3 so any player falls. One whose bottom is bedrock, the world's floor, digs nothing, so it never opens the void; one past the bottom fails whole. The End has no floor, so a deep hole there opens onto the void.
- **Clear inventory:** both editions refuse to clear an empty inventory, so a stick goes in the first hotbar slot before the `clear`.
- **Random boss:** no Ender Dragon, since a summoned one circles `0,0,0` and only chases players near it, and no Elder Guardian, which can't move on land.
- **Waits and picks** (`GameCommand`, sent by `_send`):
  - A launch's `{ wait }` holds its action's next run and Test.
  - A `oneOf` is picked as it's sent, since a batch repeats one run's commands: every run of a streak gets its own boss.
  - A `mayFail` the game fails counts as done: no notice, ✓ in Test. One Tokio failed still fails, told by the locale `key` that `failed()` (`minecraft.ts`) puts on its results.
- Every id `GAME_HELPS` uses is in both editions.
- **Netherite kit:** always enchanted on Java (the user's request). Its 64 arrows are for Bedrock, whose plain bow has no Infinity.
- **Replacing yours** (`replace`, Give item and the kit) clears the player's own of that item first, so gifts don't fill the inventory. The `clear` is a `mayFail`, since both editions fail one that finds none. On armor it takes the worn piece too, and the new one goes to the inventory.
- Armor goes on at once over what the player wears, which is lost (the user's call). Only replacing works: the mod counts an `execute if` that runs nothing as failed, and Bedrock can't tell an empty slot.
- **Enchanted** (Java only; Give item and the armor, off by default): `bestEnchantments(...items)` gives every non-curse enchantment the items take, at its top level, in `#tooltip_order`. Of exclusive ones, Protection, Depth Strider, Infinity (so no Mending on the bow), Multishot, Sharpness, Density, Fortune and Loyalty stay.
  - Checked against Java 26.3's `data/minecraft/enchantment`, `tags/item/enchantable` and `tags/enchantment/exclusive_set`: all 92 enchantable items. Items that take none, or only curses, give plain.
  - They go as the `enchantments` component, a map of levels since 1.21.5 (`[enchantments={sharpness:5,…}]`).
  - Bedrock can't: `give` and `replaceitem` take no enchantments and `enchant` works only on the held item. Its actions give plain items and keep the field for a switch back to Java.
