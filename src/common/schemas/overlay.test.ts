import { describe, expect, it } from "vitest";
import { CustomGift } from "../types/overlay";
import {
  getOverlayConfig,
  localizeOverlayConfig,
  mergeOverlayConfig,
  OverlayConfig,
  OverlayConfigSchema,
  resetOverlayConfig,
  shownFields,
} from "./overlay";
import { OverlayMetaSchema } from "./store";

const GIFTS: CustomGift[] = [
  { value: 1, label: "Rose", img: "rose.png", coins: 1 },
  { value: 2, label: "Lion", img: "lion.png", coins: 29999 },
  { value: 3, label: "Heart", img: "heart.png", coins: 5 },
];

function makeConfig(): OverlayConfig {
  return {
    sections: [
      { id: "general", name: "General" },
      { id: "style", name: "Style" },
    ],
    fields: [
      {
        id: "title",
        name: "Title",
        section: "general",
        type: "input",
        attributes: {
          mode: "text",
          placeholder: "Type here",
          value: "changed",
          default: "initial",
        },
      },
      {
        id: "mode",
        name: "Mode",
        section: "general",
        type: "dropdown",
        attributes: {
          multiple: true,
          searchable: true,
          value: ["a"],
          default: ["a", "b"],
          options: [
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ],
        },
      },
      {
        id: "tint",
        name: "Tint",
        section: "style",
        type: "color",
        attributes: { value: "ff0000", default: "00ff00" },
      },
      {
        id: "show",
        name: "Show",
        section: "style",
        type: "check",
        attributes: { value: false, default: true },
      },
      {
        id: "sound",
        name: "Sound",
        section: "style",
        type: "toggle",
        attributes: { value: true, default: false },
      },
      {
        id: "gifts",
        name: "Gifts",
        section: "general",
        type: "gifts",
        attributes: { multiple: true, value: [1], default: [2, 3] },
      },
      {
        id: "size",
        name: "Size",
        section: "style",
        type: "slider",
        attributes: { value: 80, default: 50, min: 0, max: 100 },
      },
    ],
  };
}

// A font and a table of social links, whose rows name a gift
function makeTable(): OverlayConfig {
  return {
    sections: [{ id: "general", name: "General" }],
    fields: [
      {
        id: "font",
        name: "Font",
        section: "general",
        type: "font",
        attributes: { value: "Comic Sans MS", default: "" },
      },
      {
        id: "socials",
        name: "Social links",
        section: "general",
        type: "table",
        attributes: {
          max: 3,
          columns: [
            {
              id: "platform",
              name: "Platform",
              type: "dropdown",
              attributes: {
                multiple: false,
                searchable: false,
                default: "facebook",
                options: [
                  { value: "facebook", label: "Facebook" },
                  { value: "instagram", label: "Instagram" },
                ],
              },
            },
            {
              id: "username",
              name: "Username",
              type: "input",
              attributes: { mode: "text", default: "" },
            },
            {
              id: "color",
              name: "Icon color",
              type: "color",
              attributes: { default: "ffffff" },
            },
            {
              id: "gift",
              name: "Gift",
              type: "gifts",
              attributes: { multiple: false, default: 1 },
            },
          ],
          value: [
            {
              platform: "instagram",
              username: "@tokio",
              color: "ff0000",
              gift: 2,
            },
            { platform: "facebook", username: "", color: "ffffff", gift: 3 },
          ],
          default: [
            { platform: "facebook", username: "", color: "ffffff", gift: 1 },
          ],
        },
      },
    ],
  };
}

// makeConfig with one more field, shown while the conditions hold
function withWhen(
  when: OverlayConfig["fields"][number]["when"],
  config = makeConfig(),
): OverlayConfig {
  config.fields.push({
    id: "extra",
    name: "Extra",
    section: "style",
    type: "toggle",
    when,
    attributes: { value: true, default: true },
  });
  return config;
}

// makeConfig and makeTable in one, with Spanish beside most of their texts
function makeTranslated(): OverlayConfig {
  const config = makeConfig();
  const table = makeTable();
  const [general] = config.sections;
  const [title, mode] = config.fields;
  const [font, socials] = table.fields;
  general.translations = { es: "Ajustes", "es-419": "Configuración" };
  title.translations = { es: "Título" };
  if (title.type === "input") title.attributes.translations = { es: "Escribe" };
  if (mode.type === "dropdown") {
    mode.attributes.options[1].translations = { es: "Be" };
  }
  font.translations = { es: "Fuente" };
  socials.translations = { es: "Redes" };
  if (socials.type === "table") {
    const [platform, username] = socials.attributes.columns;
    platform.translations = { es: "Plataforma" };
    if (platform.type === "dropdown") {
      platform.attributes.options[0].translations = { es: "Face" };
    }
    // No placeholder to translate
    if (username.type === "input") {
      username.attributes.translations = { es: "Nombre" };
    }
  }
  config.fields.push(font, socials);
  return config;
}

// The attributes of makeTable's table
function socials(config: OverlayConfig) {
  const field = config.fields[1];
  if (field.type !== "table") throw new Error("Not a table");
  return field.attributes;
}

describe("OverlayConfigSchema", () => {
  const issues = (config: OverlayConfig) =>
    OverlayConfigSchema.safeParse(config).error?.issues.map((i) => i.path);

  it("accepts a valid config", () => {
    expect(issues(makeConfig())).toBeUndefined();
  });

  it("accepts fonts and tables", () => {
    expect(issues(makeTable())).toBeUndefined();
  });

  it("refuses a font name over 60 characters", () => {
    const config = makeTable();
    config.fields[0].attributes.value = "a".repeat(61);

    expect(issues(config)).toEqual([["fields", 0, "attributes", "value"]]);
  });

  it("points at a table's column with the id of another", () => {
    const config = makeTable();
    socials(config).columns[2].id = "platform";

    expect(issues(config)).toContainEqual([
      "fields",
      1,
      "attributes",
      "columns",
      2,
      "id",
    ]);
  });

  it("refuses more rows than the table's max", () => {
    const config = makeTable();
    const table = socials(config);
    table.max = 1;

    expect(issues(config)).toEqual([["fields", 1, "attributes", "value"]]);

    table.default.push(...table.value);
    expect(issues(config)).toEqual([
      ["fields", 1, "attributes", "value"],
      ["fields", 1, "attributes", "default"],
    ]);
  });

  it("points at the rows that don't fit the columns", () => {
    const config = makeTable();
    const table = socials(config);
    const row = {
      platform: "facebook",
      username: "",
      color: "ffffff",
      gift: 1,
    };
    table.value = [
      // A missing cell, an extra one, and a cell of another kind
      { platform: "facebook", color: "ffffff", gift: 1 },
      { ...row, extra: "x" },
      { ...row, username: true },
    ];
    table.default = [{ ...row, color: "red" }];

    expect(issues(config)).toEqual([
      ["fields", 1, "attributes", "value", 0],
      ["fields", 1, "attributes", "value", 1],
      ["fields", 1, "attributes", "value", 2],
      ["fields", 1, "attributes", "default", 0],
    ]);
  });

  it("points at the field whose section doesn't exist", () => {
    const config = makeConfig();
    config.fields[2].section = "missing";

    expect(issues(config)).toEqual([["fields", 2, "section"]]);
  });

  it("points at a field with the id of another", () => {
    const config = makeConfig();
    config.fields[3].id = "title";

    expect(issues(config)).toEqual([["fields", 3, "id"]]);
  });

  it("keeps the translations", () => {
    expect(OverlayConfigSchema.parse(makeTranslated())).toEqual(
      makeTranslated(),
    );
  });

  it("keeps conditions on earlier fields", () => {
    const when = {
      mode: ["a", "b"],
      size: { not: 0 },
      show: true,
      gifts: 2,
      title: { not: ["", "x"] },
    };

    const parsed = OverlayConfigSchema.parse(withWhen(when));

    expect(parsed.fields.at(-1)?.when).toEqual(when);
  });

  it("refuses a condition on a later, unknown or table field", () => {
    const config = withWhen({ extra: true, missing: 1 });
    config.fields[0].when = { show: true };
    expect(issues(config)).toEqual([
      ["fields", 0, "when", "show"],
      ["fields", 7, "when", "extra"],
      ["fields", 7, "when", "missing"],
    ]);

    const table = makeTable();
    table.fields.push({ ...makeConfig().fields[3], section: "general" });
    table.fields[2].when = { socials: { not: 1 } };
    expect(issues(table)).toEqual([["fields", 2, "when", "socials"]]);
  });

  it("refuses a value the named field can't have", () => {
    // Not an option, out of range, a boolean for a dropdown, text for a check
    const config = withWhen({
      mode: "z",
      size: { not: [50, 200] },
      tint: "00ff00",
      show: "yes",
    });
    config.fields[2].when = { mode: true };

    expect(issues(config)).toEqual([
      ["fields", 2, "when", "mode"],
      ["fields", 7, "when", "mode"],
      ["fields", 7, "when", "size"],
      ["fields", 7, "when", "show"],
    ]);
  });
});

describe("localizeOverlayConfig", () => {
  it("takes the language's texts, or its base language's", () => {
    const es = localizeOverlayConfig(makeTranslated(), "es-419");
    const [title, mode, , , , , , font, socials] = es.fields;

    expect(es.sections.map((s) => s.name)).toEqual(["Configuración", "Style"]);
    expect(es.fields.map((f) => f.name)).toEqual([
      "Título",
      "Mode",
      "Tint",
      "Show",
      "Sound",
      "Gifts",
      "Size",
      "Fuente",
      "Redes",
    ]);
    expect(title.type === "input" && title.attributes.placeholder).toBe(
      "Escribe",
    );
    expect(
      mode.type === "dropdown" && mode.attributes.options.map((o) => o.label),
    ).toEqual(["A", "Be"]);
    expect(font.attributes.value).toBe("Comic Sans MS");

    if (socials.type !== "table") throw new Error("Not a table");
    const [platform, username] = socials.attributes.columns;
    expect(socials.attributes.columns.map((c) => c.name)).toEqual([
      "Plataforma",
      "Username",
      "Icon color",
      "Gift",
    ]);
    expect(
      platform.type === "dropdown" &&
        platform.attributes.options.map((o) => o.label),
    ).toEqual(["Face", "Instagram"]);
    expect(username.attributes).not.toHaveProperty("placeholder");
  });

  it("keeps the texts as written in another language", () => {
    expect(localizeOverlayConfig(makeTranslated(), "en")).toEqual(
      makeTranslated(),
    );
  });

  it("doesn't change its input", () => {
    const config = makeTranslated();

    localizeOverlayConfig(config, "es");

    expect(config).toEqual(makeTranslated());
  });
});

describe("shownFields", () => {
  const shows = (config: OverlayConfig) => shownFields(config).has("extra");

  it("shows the fields without conditions", () => {
    expect([...shownFields(makeConfig())]).toEqual(
      makeConfig().fields.map((f) => f.id),
    );
  });

  it("shows a field while the named field has the value", () => {
    const config = withWhen({ show: true });
    expect(shows(config)).toBe(false);

    config.fields[3].attributes.value = true;
    expect(shows(config)).toBe(true);
  });

  it("needs every condition to hold", () => {
    expect(shows(withWhen({ sound: true, size: 80 }))).toBe(true);
    expect(shows(withWhen({ sound: true, size: 50 }))).toBe(false);
  });

  it("matches any value of a list, and none with not", () => {
    expect(shows(withWhen({ size: [50, 80] }))).toBe(true);
    expect(shows(withWhen({ size: [50, 60] }))).toBe(false);
    expect(shows(withWhen({ size: { not: [50, 60] } }))).toBe(true);
    expect(shows(withWhen({ size: { not: 80 } }))).toBe(false);
  });

  it("matches a list value when any of its items does", () => {
    expect(shows(withWhen({ mode: "a" }))).toBe(true);
    expect(shows(withWhen({ mode: "b" }))).toBe(false);
    expect(shows(withWhen({ mode: { not: "a" } }))).toBe(false);
    expect(shows(withWhen({ gifts: [1, 3] }))).toBe(true);
  });

  it("hides a field whose named field is hidden", () => {
    // extra is on but hidden, so the field after it is hidden too
    const config = withWhen({ show: true });
    config.fields.push({
      id: "after",
      name: "After",
      section: "style",
      type: "check",
      when: { extra: true },
      attributes: { value: false, default: false },
    });
    expect(shownFields(config).has("after")).toBe(false);

    config.fields[3].attributes.value = true;
    expect(shownFields(config).has("after")).toBe(true);
  });
});

describe("resetOverlayConfig", () => {
  it("sets every value back to its default and keeps the rest", () => {
    const config = makeConfig();
    const reset = resetOverlayConfig(config);

    expect(reset.sections).toEqual(config.sections);
    expect(reset.fields).toHaveLength(config.fields.length);

    reset.fields.forEach((field, i) => {
      const original = config.fields[i];
      expect(field.attributes.value).toEqual(field.attributes.default);
      expect({
        ...field,
        attributes: { ...field.attributes, value: null },
      }).toEqual({
        ...original,
        attributes: { ...original.attributes, value: null },
      });
    });
  });

  it("copies array defaults and does not mutate the input", () => {
    const config = makeConfig();
    const snapshot = structuredClone(config);
    const reset = resetOverlayConfig(config);

    expect(config).toEqual(snapshot);

    for (const field of reset.fields) {
      const { value, default: fallback } = field.attributes;
      if (Array.isArray(fallback)) {
        expect(value).toEqual(fallback);
        expect(value).not.toBe(fallback);
      }
    }
  });

  it("sets a table back to a copy of its default rows", () => {
    const config = makeTable();
    const table = socials(resetOverlayConfig(config));

    expect(table.value).toEqual(socials(config).default);
    expect(table.value).not.toBe(table.default);
    expect(table.value[0]).not.toBe(table.default[0]);
  });
});

describe("getOverlayConfig", () => {
  it("keys each field's value by id, with colors prefixed", () => {
    expect(getOverlayConfig(makeConfig(), GIFTS)).toEqual({
      title: "changed",
      mode: ["a"],
      tint: "#ff0000",
      show: false,
      sound: true,
      gifts: [GIFTS[0]],
      size: 80,
    });
  });

  it("gives one gift for a single gift field, or none without the list", () => {
    const config = makeConfig();
    config.fields[5] = {
      id: "gifts",
      name: "Gift",
      section: "general",
      type: "gifts",
      attributes: { multiple: false, value: 3, default: 1 },
    };

    expect(getOverlayConfig(config, GIFTS).gifts).toEqual(GIFTS[2]);
    expect(getOverlayConfig(config, null).gifts).toBeUndefined();
  });

  it("drops unknown gifts, and gives none without the gift list", () => {
    const config = makeConfig();
    config.fields[5].attributes.value = [1, 99];

    expect(getOverlayConfig(config, GIFTS).gifts).toEqual([GIFTS[0]]);
    expect(getOverlayConfig(config, null).gifts).toEqual([]);
  });

  it("gives a font's name and a table's rows, each cell read like a field", () => {
    expect(getOverlayConfig(makeTable(), GIFTS)).toEqual({
      font: "Comic Sans MS",
      socials: [
        {
          platform: "instagram",
          username: "@tokio",
          color: "#ff0000",
          gift: GIFTS[1],
        },
        {
          platform: "facebook",
          username: "",
          color: "#ffffff",
          gift: GIFTS[2],
        },
      ],
    });
  });
});

describe("mergeOverlayConfig", () => {
  // A newer version as it ships, with its defaults as values.
  const newer = () => resetOverlayConfig(makeConfig());

  it("keeps the saved values", () => {
    expect(mergeOverlayConfig(newer(), makeConfig())).toEqual(makeConfig());
  });

  it("follows the new version's sections and fields", () => {
    const next = newer();
    next.sections.push({ id: "extra", name: "Extra" });
    next.fields.push({
      id: "label",
      name: "Label",
      section: "extra",
      type: "input",
      attributes: { mode: "text", value: "Hi", default: "Hi" },
    });
    // Drops the color
    next.fields.splice(2, 1);

    const merged = mergeOverlayConfig(next, makeConfig());

    expect(merged.sections).toEqual(next.sections);
    expect(merged.fields.map((f) => f.id)).toEqual(
      next.fields.map((f) => f.id),
    );
    expect(merged.fields.at(-1)?.attributes.value).toBe("Hi");
    expect(merged.fields[0].attributes.value).toBe("changed");
  });

  it("leaves out values that no longer fit", () => {
    const next = newer();
    next.fields[0] = {
      id: "title",
      name: "Title",
      section: "general",
      type: "input",
      attributes: { mode: "number", value: 5, default: 5 },
    };
    next.fields[1] = {
      id: "mode",
      name: "Mode",
      section: "general",
      type: "dropdown",
      attributes: {
        multiple: true,
        searchable: false,
        value: ["b"],
        default: ["b"],
        options: [
          { value: "b", label: "B" },
          { value: "c", label: "C" },
        ],
      },
    };
    next.fields[3] = {
      id: "show",
      name: "Show",
      section: "style",
      type: "toggle",
      attributes: { value: true, default: true },
    };
    next.fields[6] = {
      id: "size",
      name: "Size",
      section: "style",
      type: "slider",
      attributes: { value: 20, default: 20, min: 0, max: 40 },
    };

    const merged = mergeOverlayConfig(next, makeConfig());

    // A number now, an option that's gone, another type, out of range
    for (const i of [0, 1, 3, 6])
      expect(merged.fields[i]).toEqual(next.fields[i]);
    expect(merged.fields[2].attributes.value).toBe("ff0000");
  });

  it("keeps a table's saved rows", () => {
    expect(
      mergeOverlayConfig(resetOverlayConfig(makeTable()), makeTable()),
    ).toEqual(makeTable());
  });

  it("keeps a table the streamer emptied", () => {
    const saved = makeTable();
    socials(saved).value = [];

    const merged = mergeOverlayConfig(resetOverlayConfig(makeTable()), saved);

    expect(socials(merged).value).toEqual([]);
  });

  it("fits a table's saved rows to the new version's columns", () => {
    const next = resetOverlayConfig(makeTable());
    const table = socials(next);
    table.max = 1;
    table.columns = [
      // Instagram is gone
      {
        id: "platform",
        name: "Platform",
        type: "dropdown",
        attributes: {
          multiple: false,
          searchable: false,
          default: "facebook",
          options: [
            { value: "facebook", label: "Facebook" },
            { value: "tiktok", label: "TikTok" },
          ],
        },
      },
      // Another type, the gift's column is gone, and a new column
      {
        id: "username",
        name: "Username",
        type: "check",
        attributes: { default: false },
      },
      {
        id: "color",
        name: "Icon color",
        type: "color",
        attributes: { default: "ffffff" },
      },
      {
        id: "label",
        name: "Label",
        type: "input",
        attributes: { mode: "text", default: "Hi" },
      },
    ];
    table.default = [
      { platform: "facebook", username: false, color: "ffffff", label: "Hi" },
    ];

    const merged = mergeOverlayConfig(next, makeTable());

    // The first row alone, as the new max is 1
    expect(socials(merged).value).toEqual([
      { platform: "facebook", username: false, color: "ff0000", label: "Hi" },
    ]);
    expect(OverlayConfigSchema.safeParse(merged).success).toBe(true);
  });

  it("takes the new version's conditions and translations", () => {
    const next = withWhen({ show: true }, resetOverlayConfig(makeTranslated()));

    const merged = mergeOverlayConfig(next, makeConfig());

    expect(merged.fields.at(-1)?.when).toEqual({ show: true });
    expect(merged.sections).toEqual(next.sections);
    expect(merged.fields.map((f) => f.translations)).toEqual(
      next.fields.map((f) => f.translations),
    );
    expect(merged.fields[0].attributes).toEqual({
      ...next.fields[0].attributes,
      value: "changed",
    });
  });

  it("doesn't change its inputs", () => {
    const next = newer();
    const saved = makeConfig();
    const snapshot = structuredClone({ next, saved });

    const merged = mergeOverlayConfig(next, saved);

    expect({ next, saved }).toEqual(snapshot);
    expect(merged.fields[1].attributes.value).not.toBe(
      saved.fields[1].attributes.value,
    );
  });
});

describe("OverlayMetaSchema", () => {
  const info = { name: "Chat", version: "1.0.0", config: false };

  it("reads where an overlay works, leaving out unknown platforms", () => {
    const platforms = (value: unknown) =>
      OverlayMetaSchema.parse({ ...info, platforms: value }).platforms;

    expect(platforms(["tiktok", "someday", "youtube"])).toEqual([
      "tiktok",
      "youtube",
    ]);
    expect(platforms("any")).toBe("any");
    expect(platforms(undefined)).toBeUndefined();
    expect(
      OverlayMetaSchema.safeParse({ ...info, platforms: "tiktok" }).success,
    ).toBe(false);
  });

  it("reads the room it needs, leaving out a size it can't use", () => {
    const size = (value: unknown) => {
      const parsed = OverlayMetaSchema.parse({ ...info, size: value });
      expect(parsed.name).toBe("Chat");
      return parsed.size;
    };

    expect(size({ width: 440, height: 340 })).toEqual({
      width: 440,
      height: 340,
    });
    expect(size("fill")).toBe("fill");
    expect(OverlayMetaSchema.parse(info)).toEqual(info);
    for (const bad of [
      "440x340",
      300,
      null,
      { width: 440 },
      { width: 0, height: 340 },
      { width: 440, height: 100_000 },
    ]) {
      expect(size(bad)).toBeUndefined();
    }
  });

  it("reads the first Tokio that runs it", () => {
    expect(
      OverlayMetaSchema.parse({ ...info, tokio: "0.2.0-beta.2" }).tokio,
    ).toBe("0.2.0-beta.2");
  });
});
