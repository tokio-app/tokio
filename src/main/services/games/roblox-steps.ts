import {
  GAME_STEP_MAX_AMOUNT,
  ROBLOX_GIVE_MAX_AMOUNT,
  type GameStep,
  type RobloxEffect,
} from "@/common/schemas";
import { SPAWN_GAP_MS } from "./commands";

// The kit's caps (its PROTOCOL.md): a message's bytes of UTF-8, a spawn's
// name and a message's or event's text, in bytes, and a run's steps
export const ROBLOX_MESSAGE_MAX_BYTES = 1024;
export const ROBLOX_NAME_MAX_BYTES = 60;
export const ROBLOX_TEXT_MAX_BYTES = 200;
const MAX_STEPS = 20;

// The protocol's version Tokio speaks
export const ROBLOX_PROTOCOL = 1;

// One step as the kit takes it
export type RobloxStep =
  | { type: "spawn"; model: string; amount: number; name: string }
  | { type: "give"; tool: string; amount: number }
  | { type: "explosion"; kill: boolean }
  | { type: "launch"; height: number }
  | { type: "effect"; effect: RobloxEffect; seconds: number }
  | { type: "reset" }
  | { type: "heal" }
  | { type: "message"; text: string }
  | { type: "event"; event: string; text: string };

export type RobloxRunMessage = {
  id: string;
  action: string;
  steps: RobloxStep[];
};

// A message as the relay publishes it
export const robloxMessage = (
  gen: number,
  body: { runs: RobloxRunMessage[] } | { stop: true } | { hello: true },
) => JSON.stringify({ v: ROBLOX_PROTOCOL, gen, ...body });

export const byteLength = (text: string) => Buffer.byteLength(text, "utf8");

// The text cut to max bytes of UTF-8, at a code point boundary
export function cutBytes(text: string, max: number): string {
  let bytes = 0;
  let out = "";
  for (const char of text) {
    bytes += byteLength(char);
    if (bytes > max) break;
    out += char;
  }
  return out;
}

/**
 * Makes text safe for the kit: line breaks become spaces, control
 * characters and lone surrogates go, and it's cut to max bytes. The kit
 * filters it with TextService before anyone sees it.
 */
export function robloxValue(text: string, max = ROBLOX_TEXT_MAX_BYTES) {
  return cutBytes(
    text
      .replace(/\s+/g, " ")
      .replace(/[\p{Cc}\p{Cs}]/gu, "")
      .trim(),
    max,
  );
}

const clamp = (value: number, max: number) =>
  Math.min(Math.max(Math.round(value), 1), max);

/**
 * An action's steps as the kit takes them, and how long one run plays: each
 * spawn sends its models SPAWN_GAP_MS apart, and nothing else takes time.
 * `fill` fills the trigger's variables, each value through robloxValue.
 * Minecraft's own steps have no Roblox step and are left out.
 * shortcut: a run past the kit's 20 steps keeps its first 20; the page
 * offers no more than a few, so cap them there if that changes.
 */
export function robloxRun(
  steps: GameStep[],
  fill: (text: string) => string,
): { steps: RobloxStep[]; ms: number } {
  const text = (template: string, max: number) =>
    robloxValue(fill(template), max);
  const out = steps.flatMap((step): RobloxStep[] => {
    switch (step.type) {
      case "spawn": {
        const amount = clamp(step.amount, GAME_STEP_MAX_AMOUNT);
        return [
          {
            type: "spawn",
            model: step.mob,
            amount,
            name: text(step.name, ROBLOX_NAME_MAX_BYTES),
          },
        ];
      }
      case "give":
        return [
          {
            type: "give",
            tool: step.item,
            amount: clamp(step.amount, ROBLOX_GIVE_MAX_AMOUNT),
          },
        ];
      case "explosion":
        return [{ type: "explosion", kill: step.kill }];
      case "launch":
        return [{ type: "launch", height: step.height }];
      case "effect":
        return [{ type: "effect", effect: step.effect, seconds: step.seconds }];
      case "reset":
      case "heal":
        return [{ type: step.type }];
      case "message":
        return [
          { type: "message", text: text(step.text, ROBLOX_TEXT_MAX_BYTES) },
        ];
      case "event":
        return [
          {
            type: "event",
            event: step.event,
            text: text(step.text, ROBLOX_TEXT_MAX_BYTES),
          },
        ];
      default:
        return [];
    }
  });
  const kept = out.slice(0, MAX_STEPS);
  const ms = kept.reduce(
    (sum, step) =>
      step.type === "spawn" ? sum + (step.amount - 1) * SPAWN_GAP_MS : sum,
    0,
  );
  return { steps: kept, ms };
}
