import { GAME_PICTURES } from "../schemas";
import type { GamePicture, ModGame } from "../schemas";
import { PICTURE_PIXELS } from "./picture-pixels";
import { sprite } from "./sprites";

type ShownBy = Partial<Record<GamePicture, string>>;

// What shows each picture in the mod games: the ids of their actions and of the
// tools viewers hand over, in every game, or in one after its name and a dot.
// An id that is a picture's own shows that one without being here.
export const MOD_PICTURES: ShownBy = {
  arrow_down: "crouch",
  arrows: "reverse_controls",
  backpack: "drop_item drop_items throw_item",
  bag: "bag_up big_bag fill_bag",
  bag_burst: "bag_hole burst_bag empty_bag spill_bag",
  balls: "rain_balls rain_balls_around",
  banana: "banana_peels",
  bandage: "hurt injury",
  battery: "bonus_stamina",
  beacon: "transmitter",
  bean: "give_magic_bean",
  bee: "bees",
  beetle: "beetles",
  bell: "noise",
  bill: "bills bills_back boost_bill give_euros give_money money_give",
  black_hole: "hole singularity",
  boat: "boat_launch boat_push boat_spin",
  bolt: "infinite_stamina",
  bone: "skeleton",
  bowl: "hunger starve",
  broom: "clean_balls clean_balls_around",
  bulb: "blackout lights_out",
  bullets: "ammo_full",
  burst: "ball_burst strong_recoil",
  cactus: "thorns",
  calendar: "restart_day",
  camera: "camera_shake",
  campfire: "warp_camp",
  can: "give_energy_drink",
  cannon: "give_rope_cannon give_scout_cannon",
  carrot: "carrots",
  carrot_bomb: "exploding_carrot",
  carrot_rain: "carrot_burst",
  cart: "cart_recall",
  chest: "jackpot_crate treasure",
  clock: "add_time golden_minute",
  coin: "cash coins give_coins",
  coin_stacks: "coins_back",
  crab: "crabs spider_crab",
  cup: "giant_sips lucky_sips",
  curse: "give_cursed_skull",
  dice: "random_tool shuffle_status",
  door: "creature_leaves",
  double: "double_money double_pay",
  drill: "drillvac",
  drone: "drones",
  drop: "drippers sea_down",
  drumstick: "feed random_food",
  eel: "eels",
  elf: "elves scare_elves",
  eye: "reverse_look",
  eyes: "creature_dangerous",
  fast_forward: "double_speed fast_motion",
  feather: "low_gravity",
  first_aid: "cleanse give_first_aid",
  fish: "fish_rain giant_fish tiny_fish",
  flag: "ballpicker.teleport give_checkpoint to_start",
  flame: "burn_fish fire frenzy",
  float: "quick_bites",
  fork: "stormfork",
  frog: "jumping",
  gift: "gift_drop",
  gingerbread: "gingerbread_swarm",
  glider: "give_glider",
  glove: "push",
  gold_ball: "gold_turn rain_golden",
  gold_bars: "golden_pallet",
  gold_fish: "shiny_fish",
  gold_hand: "golden_touch",
  golf_ball: "ballpicker.rain_balls",
  grenade: "grenades",
  gull: "albatross gulls",
  half: "half_pay",
  hammer: "thumper",
  hand: "bare_hands",
  hat: "scoutmaster",
  heart: "boss_heal heal",
  hook: "winch",
  hourglass: "drink_or_lose slow_motion time_warp",
  ice: "freeze",
  island: "last_island next_island",
  jetpack: "give_jetpack",
  jug: "bottomless fill_belly",
  kind_monster: "creature_harmless",
  knocked_out: "pass_out",
  level_up: "levels",
  lifebuoy: "rescue",
  lollipop: "give_lollipop",
  low_battery: "drain_stamina",
  lunchbox: "give_pandoras_box",
  magnet: "super_collect tiny_magnet",
  medicine: "give_cure_all",
  megaphone: "fake_closing sea_horn",
  money_rain: "avalanche",
  monster: "jumpscare",
  moon: "night",
  mountain: "next_area",
  muscle: "strong_hits",
  mushroom: "mystery_mushroom spores",
  mystery_box: "random_item",
  pan: "cook_fish",
  parachute: "give_parachute",
  piggy_bank: "pocket_bank",
  pike: "old_pike",
  piranha: "angry_fish giant_piranha piranhas",
  plane: "air_strike",
  portal: "teleport warp_friend",
  price_tag: "flash_sale sale",
  quake: "earthquake",
  rainbow_ball: "rain_rainbow",
  rake: "bonk",
  reel: "fast_reel",
  robber: "money_take robbery steal_coins steal_euros steal_money",
  robot: "robots",
  rocket: "launch",
  rope: "give_rope",
  scorpion: "scorpions",
  shark: "blue_shark goblin_shark",
  shield: "invincible",
  ship: "tanker",
  shredder: "overdrive",
  skull: "creature_kill kill",
  snail: "slow slow_reel slow_walk",
  sneaker: "fast fast_walk",
  snowflake: "cold",
  spring: "high_jump",
  star: "points skill_points",
  stars: "knock_down trip",
  stone: "petrify",
  straw: "multistraw thin_straw",
  sun: "day sunrise",
  sword: "boss_hurt",
  target: "steady_aim",
  teddy: "give_bing_bong",
  thermometer: "heat",
  tiny_bag: "bag_down",
  toilet: "toilet_jackpot",
  tornado: "spout",
  tshirt: "random_skin",
  tumbleweed: "tumbleweeds",
  tunnel: "tunnel_vision",
  vacuum: "hand_vacuum",
  vent: "vent_scare",
  wave: "sea_up",
  weight: "heavy_fish",
  wet_floor: "slippery",
  whale: "bowhead_whale",
  winged_heart: "checkpoint revive",
  wings: "fly",
  worm: "give_bait",
  wrench: "jam tool_jam",
  zombie: "zombies",
  zzz: "drowsy",
  no_battery: "numb",
  no_boat: "motor_off",
  no_bullets: "ammo_empty",
  no_cart: "cart_kick",
  no_clock: "remove_time",
  no_eye: "blind hide_hud",
  no_fish: "line_snap",
  no_float: "no_bites",
  no_robot: "robot_strike",
  no_target: "bad_aim",
  no_worm: "steal_bait",
};

// In Minecraft: Tokio's hazards, helps, weathers and times, and the mobs and
// items there's a picture of, by both editions' ids. Any other has none.
export const MINECRAFT_PICTURES: ShownBy = {
  anvil: "anvil",
  apple: "apple",
  armor: "netherite_armor netherite_kit netherite_chestplate",
  bee: "bee",
  bell: "bell",
  bolt: "lightning lightning_bolt",
  bone: "bone",
  boss: "random_boss ender_dragon warden wither",
  bow: "bow",
  bowl: "bowl",
  bubbles: "water_breathing",
  bucket: "bucket",
  bulb: "lights_out",
  burst: "charged_creeper creeper",
  cactus: "cactus",
  cage: "obsidian_prison",
  camel: "camel",
  campfire: "campfire",
  carrot: "carrot",
  chest: "chest",
  chicken: "chicken chicken_jockey",
  clock: "clock",
  dizzy: "dizzy",
  dynamite: "tnt tnt_ring",
  eye: "night_vision",
  fangs: "evoker_fangs",
  feather: "slow_falling feather",
  fish: "tropical_fish tropicalfish cod salmon",
  flame: "lava_lake fire_resistance",
  frog: "frog",
  gem: "diamond",
  ghost: "invisibility ghast",
  gold_bars: "gold_ingot",
  gold_heart: "absorption",
  heart: "heal",
  honey: "honey_trap honey_bottle",
  ice: "freeze ice",
  kraken: "squid glow_squid",
  laser: "laser super_laser super_duper_laser",
  meteor: "meteor",
  moon: "night midnight",
  muscle: "strength",
  poison: "harming",
  portal: "random_teleport",
  pufferfish: "pufferfish",
  rain: "rain",
  rocket: "launch firework_rocket fireworks_rocket",
  rod: "fishing_rod",
  shield: "resistance shield",
  shovel:
    "hole wooden_shovel stone_shovel copper_shovel iron_shovel golden_shovel diamond_shovel netherite_shovel",
  skull: "skeleton stray bogged parched wither_skeleton",
  sneaker: "speed",
  spider: "spider cave_spider",
  spin: "turn_around",
  spring: "jump_boost",
  storm: "thunder",
  sun: "clear day noon",
  sword:
    "wooden_sword stone_sword copper_sword iron_sword golden_sword diamond_sword netherite_sword",
  trash: "clear_inventory",
  wave: "launch_water",
  web: "cobweb_trap cobweb web",
  winged_heart: "regeneration",
  wings: "elytra",
  zombie: "zombie husk drowned zombie_villager",
};

const PICTURES: ReadonlySet<string> = new Set(GAME_PICTURES);
const isPicture = (id: string): id is GamePicture => PICTURES.has(id);

const byId = (shown: ShownBy) => {
  const pictures = new Map<string, GamePicture>();
  for (const [picture, ids] of Object.entries(shown)) {
    if (!isPicture(picture)) continue;
    for (const id of ids.split(" ")) pictures.set(id, picture);
  }
  return pictures;
};
const MOD_IDS = byId(MOD_PICTURES);
const MINECRAFT_IDS = byId(MINECRAFT_PICTURES);

/** Tokio's picture of a mod game's action, none for one it doesn't know */
export function modPicture(
  game: ModGame,
  action: string,
): GamePicture | undefined {
  const known = MOD_IDS.get(`${game}.${action}`) ?? MOD_IDS.get(action);
  if (known) return known;
  if (isPicture(action)) return action;
  // A tool viewers hand over shows itself, and one they take away crossed out
  const [, tool, taken] =
    /^(.+)_(?:on|lend|give|(off|take))$/.exec(action) ?? [];
  const given = tool && modPicture(game, tool);
  const shown = taken ? `no_${given}` : given;
  return shown && isPicture(shown) ? shown : undefined;
}

/** Tokio's picture of what a step makes or does in Minecraft, by its id */
export const minecraftPicture = (id: string) => MINECRAFT_IDS.get(id);

// A red line across it, edged in black
const crossed = (rows: string[]) =>
  rows.map((row, y) =>
    Array.from(row, (pixel, x) => {
      const off = x - y;
      if (Math.min(x, y) < 1 || Math.max(x, y) > 14) return pixel;
      if (off === 0 || off === 1) return "r";
      if (off === -1) return "d";
      return Math.abs(off) === 2 ? "k" : pixel;
    }).join(""),
  );

const PIXELS: Record<string, string> = PICTURE_PIXELS;
const urls = new Map<GamePicture, string>();

/** One of Tokio's pictures as a data: URL, drawn the first time it shows */
export function gamePictureURL(picture: GamePicture) {
  const made = urls.get(picture);
  if (made) return made;
  const drawn = picture.replace(/^no_/, "");
  const rows = PIXELS[drawn].trim().split("\n");
  const url = sprite(drawn === picture ? rows : crossed(rows));
  urls.set(picture, url);
  return url;
}
