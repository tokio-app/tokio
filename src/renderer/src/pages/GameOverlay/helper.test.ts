import { GameAction, GamesOverlaySchema } from "@/common/schemas";
import { createAction } from "@/common/util";
import { describe, expect, it } from "vitest";
import { columnOf, placeAction, setTextPlace, textPlace } from "./helper";

const action = (
  id: string,
  column: number,
  edition: GameAction["edition"] = "bedrock",
): GameAction => {
  const base = createAction(edition);
  return { ...base, id, overlay: { ...base.overlay, column } };
};

describe("placeAction", () => {
  // Minecraft's in two columns, another game's between them
  const actions = () => [
    action("a1", 1),
    action("p1", 1, "playrooms"),
    action("a2", 2, "java"),
    action("a3", 1),
  ];
  const placed = (
    list: GameAction[],
    ...args: [id: string, column: number, before: string | null]
  ) => {
    placeAction(list, ...args, 3);
    return list.map((a) => `${a.id}:${a.overlay.column}`);
  };

  it("puts an action in front of another, in its column", () => {
    expect(placed(actions(), "a3", 1, "a1")).toEqual([
      "a3:1",
      "a1:1",
      "p1:1",
      "a2:2",
    ]);
    expect(placed(actions(), "a1", 2, "a2")).toEqual([
      "p1:1",
      "a1:2",
      "a2:2",
      "a3:1",
    ]);
  });

  it("puts it last in a column, after its game's last there", () => {
    expect(placed(actions(), "a1", 1, null)).toEqual([
      "p1:1",
      "a2:2",
      "a3:1",
      "a1:1",
    ]);
    // Not after the other game's, though it's further on
    expect(
      placed([...actions(), action("p2", 2, "playrooms")], "a3", 2, null),
    ).toEqual(["a1:1", "p1:1", "a2:2", "a3:2", "p2:2"]);
  });

  it("leaves it in place in an empty column", () => {
    expect(placed(actions(), "a1", 3, null)).toEqual([
      "a1:3",
      "p1:1",
      "a2:2",
      "a3:1",
    ]);
  });

  it("counts one past the last column as in the last", () => {
    const list = [action("a1", 1), action("a2", 4), action("a3", 1)];

    expect(columnOf(list[1], 3)).toBe(3);
    expect(placed(list, "a1", 3, null)).toEqual(["a2:4", "a1:3", "a3:1"]);
  });

  it("changes nothing in front of itself, or for one that's gone", () => {
    const before = ["a1:1", "p1:1", "a2:2", "a3:1"];

    expect(placed(actions(), "a1", 1, "a1")).toEqual(before);
    expect(placed(actions(), "gone", 2, null)).toEqual(before);
  });
});

describe("textPlace", () => {
  it("is one choice, saved as the look's two switches", () => {
    const look = GamesOverlaySchema.parse({});
    expect(textPlace(look)).toBe("beside");

    setTextPlace(look, "below");
    expect(textPlace(look)).toBe("below");
    expect(look).toMatchObject({ text_below: true, pictures_only: false });

    setTextPlace(look, "none");
    expect(textPlace(look)).toBe("none");
    expect(look).toMatchObject({ text_below: false, pictures_only: true });

    // A look saved with both on hides the texts by the pictures
    expect(textPlace({ ...look, text_below: true })).toBe("none");
  });
});
