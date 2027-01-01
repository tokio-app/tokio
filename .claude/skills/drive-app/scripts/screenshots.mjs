// Retakes the README's screenshots into .github/screenshots/, and the
// website's docs screenshots into ../tokio-web/src/assets/screenshots/ when
// that repo is there. A steps file for drive.mjs, see ../SKILL.md:
//
//   node .claude/skills/drive-app/scripts/drive.mjs --scale 2 .claude/skills/drive-app/scripts/screenshots.mjs
//
// With --lang es-419 or pt-BR it takes only the docs' screenshots, in that
// language, into its folder (screenshots/es/, screenshots/pt/).
//
// The README's are 1200x800 whatever the scale; the docs' are crops of what
// each section describes, at the device scale, so --scale 2 keeps them sharp.
// It installs official overlays, so it needs the network, and takes its gifts
// from ~/.tokio/extra/gifts.json, which drive.mjs copies. The phone remote's
// page is shot in the installed Microsoft Edge (Playwright's msedge channel).
// Every viewer, key and network address in the shots is made up.
import { chromium } from "@playwright/test";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "../../../..");
const out = join(repo, ".github", "screenshots");
const website = join(repo, "..", "tokio-web");
const docsRoot = join(website, "src", "assets", "screenshots");
const locale = (tag) =>
  JSON.parse(
    readFileSync(
      join(repo, "src", "common", "i18n", "locales", `${tag}.json`),
      "utf8",
    ),
  );
const en = locale("en");

// What the pictures show that the streamer or a viewer typed, by language
const TYPED = {
  es: {
    "Thanks for the follow, {username}!": "¡Gracias por seguirme, {username}!",
    "brb, getting a drink": "ntp, voy por algo de tomar",
    brb: "ntp",
    "be right back": "no te preocupes",
    "good game": "buena partida",
    "say {username} sent {count} {gift}": "say {username} envió {count} {gift}",
    "Object successfully summoned": "Objeto invocado correctamente",
    "Gave Diamond * 3 to Steve": "Se dio Diamante * 3 a Steve",
    "The block couldn't be placed": "No se pudo colocar el bloque",
    "My overlay": "Mi overlay",
    "Just Chatting": "Solo charla",
    "Thank followers": "Gracias por seguir",
    "Big gifts": "Regalos grandes",
    Shares: "Compartidos",
    Regulars: "Habituales",
    "this song is a vibe 🎶": "esta canción es un temazo 🎶",
    "hi from Lisbon 👋": "saludos desde Lima 👋",
    "{likes} likes": "{likes} me gusta",
    "My voice": "Mi voz",
    "my-voice.wav": "mi-voz.wav",
    "Which game next?": "¿Qué juego sigue?",
    "Signed jersey": "Camiseta firmada",
    "Dare wheel": "Ruleta de retos",
    "Sing a song": "Canta una canción",
    "10 push-ups": "10 flexiones",
    "Talk in an accent": "Habla con acento",
    "Eat a lemon": "Come un limón",
    "Dance for 30 s": "Baila 30 s",
    "Jackpot dare": "Reto sorpresa",
  },
  pt: {
    "Thanks for the follow, {username}!": "Valeu por seguir, {username}!",
    "brb, getting a drink": "vc joga demais",
    brb: "vc",
    "be right back": "você",
    "good game": "bom jogo",
    "say {username} sent {count} {gift}":
      "say {username} enviou {count} {gift}",
    "Object successfully summoned": "Objeto invocado com êxito",
    "Gave Diamond * 3 to Steve": "Deu Diamante * 3 para Steve",
    "The block couldn't be placed": "O bloco não pôde ser colocado",
    "My overlay": "Meu overlay",
    "Just Chatting": "Só na conversa",
    "Thank followers": "Agradecer seguidores",
    "Big gifts": "Presentes grandes",
    Shares: "Compartilhamentos",
    Regulars: "Da casa",
    "this song is a vibe 🎶": "essa música é boa demais 🎶",
    "hi from Lisbon 👋": "oi de Salvador 👋",
    "{likes} likes": "{likes} curtidas",
    "My voice": "Minha voz",
    "my-voice.wav": "minha-voz.wav",
    "Which game next?": "Qual o próximo jogo?",
    "Signed jersey": "Camisa autografada",
    "Dare wheel": "Roleta de desafios",
    "Sing a song": "Cante algo",
    "10 push-ups": "10 flexões",
    "Talk in an accent": "Imite um robô",
    "Eat a lemon": "Coma um limão",
    "Dance for 30 s": "Dance por 30 s",
    "Jackpot dare": "Desafio bônus",
  },
};

// Chat translation's test, by the app's language: a viewer's message in
// another language, the language Google names and its translation
const TRANSLATED = {
  en: {
    to: "en",
    text: "que música boa! qual é o nome?",
    from: "pt",
    translation: "what a good song! what's it called?",
  },
  es: {
    to: "es",
    text: "what a good song! what's it called?",
    from: "en",
    translation: "¡qué buena canción! ¿cómo se llama?",
  },
  pt: {
    to: "pt",
    text: "what a good song! what's it called?",
    from: "en",
    translation: "que música boa! qual é o nome?",
  },
};

// The phone remote's song cover, made up and served at a made-up https
// address: the page loads covers only from https
const COVER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3a67"/><stop offset="1" stop-color="#e86a92"/></linearGradient></defs>
<rect width="120" height="120" fill="url(#g)"/><circle cx="78" cy="44" r="22" fill="#ffd58a" opacity=".9"/>
<path d="M0 92 L38 64 L62 84 L88 58 L120 86 L120 120 L0 120Z" fill="#141826" opacity=".85"/></svg>`;

// Three quiet chimes that fade out, two seconds as a 16-bit mono WAV, so the
// alert editor's waveform has a shape. The library names sounds by their
// content, so each needs its own pitch.
function tone(file, hz) {
  const rate = 8000;
  const samples = rate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const fade = t < 1.8 ? Math.exp(-(t % 0.6) / 0.15) : 0;
    wav.writeInt16LE(
      Math.round(Math.sin((i * 2 * Math.PI * hz) / rate) * 3000 * fade),
      44 + i * 2,
    );
  }
  writeFileSync(file, wav);
  return file;
}

const user = (name, handle) => ({ handle, name, picture: "" });

// The mod games, each with the two actions its picture shows
const MOD_GAMES = [
  {
    name: "Playrooms",
    id: "playrooms",
    follow: { action: "Rain balls", amount: "50" },
    gift: "Galaxy",
    onGift: { action: "Creature jumpscare", amount: "" },
  },
  {
    name: "Ball Picker",
    id: "ballpicker",
    follow: { action: "Shake the camera", amount: "10" },
    gift: "Rose",
    onGift: { action: "Rain balls", amount: "1000" },
  },
  {
    name: "PEAK",
    id: "peak",
    follow: { action: "Poison", amount: "10" },
    gift: "Galaxy",
    onGift: { action: "Tornado", amount: "" },
  },
  {
    name: "One Million Coins",
    id: "onemillioncoins",
    follow: { action: "Coins to the bank", amount: "500" },
    gift: "Rose",
    onGift: { action: "Coins back to the pile", amount: "1000" },
  },
  {
    name: "Shred a Billion",
    id: "shredabillion",
    follow: { action: "Money rain", amount: "100000" },
    gift: "Galaxy",
    onGift: { action: "Jam the tools", amount: "10" },
  },
  {
    name: "Quadrillion Carrots",
    id: "quadrillioncarrots",
    follow: { action: "Carrot rain", amount: "50" },
    gift: "Galaxy",
    onGift: { action: "Mandrake", amount: "" },
  },
  {
    name: "Drink the Ocean",
    id: "drinktheocean",
    follow: { action: "Lend a whale", amount: "30" },
    gift: "Galaxy",
    onGift: { action: "Kraken", amount: "" },
  },
  {
    name: "How to Fish",
    id: "howtofish",
    follow: { action: "Fish rain", amount: "20" },
    gift: "Galaxy",
    onGift: { action: "Boss: The Old Pike", amount: "" },
  },
];

// Their actions, by the id their name's key ends in
const ACTION_IDS = {
  "Rain balls": "rain_balls",
  "Creature jumpscare": "jumpscare",
  "Shake the camera": "camera_shake",
  Poison: "poison",
  Tornado: "tornado",
  "Coins to the bank": "coins",
  "Coins back to the pile": "coins_back",
  "Money rain": "money_rain",
  "Jam the tools": "tool_jam",
  "Carrot rain": "carrot_rain",
  Mandrake: "mandrake",
  "Lend a whale": "whale_lend",
  Kraken: "kraken",
  "Fish rain": "fish_rain",
  "Boss: The Old Pike": "old_pike",
};

// LIVE history's and Fans' data, sent as main's replies: the LIVEs newest first
// (days ago, minutes after 8 PM, hours, coins, gifts), the top gifters and
// the fans
const DAY = 86_400_000;
const evening = new Date().setHours(20, 0, 0, 0);
const LIVES = [
  [1, 12, 2.4, 6240, 318],
  [2, -25, 1.6, 2150, 97],
  [4, 40, 3.1, 11870, 605],
  [5, -50, 1.2, 980, 54],
  [7, 5, 2.8, 8430, 412],
  [8, 30, 1.9, 3310, 160],
  [10, -15, 2.2, 4620, 233],
  [12, 20, 3.5, 15200, 790],
  [13, -35, 1.4, 1740, 88],
].map(([days, minutes, hours, coins, gifts]) => {
  const startedAt = evening - days * DAY + minutes * 60_000;
  const endedAt = startedAt + hours * 3_600_000;
  return {
    username: "tokio.demo",
    startedAt,
    endedAt,
    coins,
    gifts,
    platforms: { tiktok: { amount: coins, gifts, giftSubs: 0 } },
  };
});
const GIFTERS = [
  ["Leo", "leo_on_air", 9870, 412],
  ["Maya", "maya.draws", 7420, 365],
  ["Sunny Fox", "sunnyfox", 5310, 248],
  ["Pixel Panda", "pixel.panda", 3980, 190],
  ["Ana", "ana.bakes", 2650, 132],
  ["Kai", "kai.k", 1820, 97],
  ["Noor", "noor22", 1240, 61],
  ["Theo", "theo.plays", 760, 38],
].map(([username, handle, coins, gifts], i) => ({
  userId: `gifter-${i}`,
  username,
  handle,
  picture: "",
  coins,
  gifts,
  giftSubs: 0,
  giftedAt: evening - (i + 1) * DAY,
}));
// TikTok's own badge for the level's tier, as the connector gets it
const badge = (level) =>
  `https://p16-webcast.tiktokcdn.com/webcast-va/fans_badge_icon_lv${Math.max(1, Math.floor(level / 10) * 10)}_v4.png~tplv-obj.image`;
const FANS = [
  ["Leo", "leo_on_air", 41, true, 1],
  ["Maya", "maya.draws", 36, true, 2],
  ["Sunny Fox", "sunnyfox", 33, false, 1],
  ["Pixel Panda", "pixel.panda", 27, false, 4],
  ["Ana", "ana.bakes", 24, true, 5],
  ["Kai", "kai.k", 18, false, 2],
  ["Noor", "noor22", 15, false, 7],
  ["Theo", "theo.plays", 12, false, 1],
  ["Jules", "jules.mp4", 9, false, 10],
].map(([username, handle, fanLevel, superfan, days], i) => ({
  userId: `fan-${i}`,
  username,
  handle,
  fanLevel,
  fanBadge: badge(fanLevel),
  superfan,
  seenAt: evening - days * DAY,
}));

export default async ({ app, page, home, push, toggle, lang = "en" }) => {
  const english = lang === "en";
  const base = lang.split("-")[0];
  const docs = english ? docsRoot : join(docsRoot, base);
  const texts = english ? en : locale(lang);
  // An English UI text in the run's language, through its key in en.json
  // (x#one and x#other count as x). A text with {params}, or whose keys
  // translate differently, names its key.
  const tr = (text, key, params = {}) => {
    const fill = (found) =>
      found.replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);
    if (english) return fill(text);
    const keys = key
      ? [key]
      : Object.keys(en)
          .filter((k) => en[k] === text)
          .map((k) => k.split("#")[0]);
    const found = new Set(keys.map((k) => texts[k] ?? texts[`${k}#other`]));
    if (found.size !== 1 || found.has(undefined)) {
      throw new Error(`No one ${lang} text for "${text}"`);
    }
    return fill([...found][0]);
  };
  // What someone typed, in the run's language
  const say = (text) => TYPED[base]?.[text] ?? text;
  if (english) mkdirSync(out, { recursive: true });
  const web = existsSync(website);
  if (web) mkdirSync(docs, { recursive: true });
  else console.log(`No ${website}: skipping the docs' screenshots.`);

  const nav = page.getByRole("navigation");
  const dialog = page.getByRole("dialog");
  const titleBar = page.getByRole("banner").first();
  const section = (title) =>
    page.locator("section").filter({
      has: page.getByRole("heading", { name: title, exact: true }),
    });
  // A section's controls, without its title column
  const body = (title) => section(title).locator('[class*="section_body"]');
  // The card around an overlay's name, in the gallery or the catalog
  const card = (name) =>
    page
      .getByRole("heading", { name, exact: true })
      .locator("xpath=ancestor::div[.//button and (.//iframe or .//img)][1]");

  const open = async (link, heading) => {
    await nav.getByRole("link", { name: link, exact: true }).click();
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
  };
  // Away from the sidebar's tooltips, without the toasts or a focused field
  const settle = async () => {
    await page.mouse.move(1190, 790);
    await page.evaluate(() => document.activeElement?.blur());
    // Only errors are alerts, so the toasts are found in their viewport
    const closes = page
      .getByRole("region", { name: tr("Notifications"), exact: true })
      .getByTitle(tr("Close"), { exact: true });
    while ((await closes.count()) > 0) {
      await closes.first().click();
    }
    await page.waitForTimeout(800);
  };
  // The README's are English only
  const shoot = async (name) => {
    if (!english) return;
    await settle();
    await page.screenshot({ path: join(out, `${name}.png`), scale: "css" });
  };
  // A docs screenshot of these elements and some room around them, below the
  // title bar unless `top` says otherwise. `width` cuts it short of empty
  // space on the right, `left` starts it further left, and `ready` waits for
  // the moment to shoot.
  const crop = async (
    name,
    targets,
    { pad = 24, width, left, top, ready } = {},
  ) => {
    if (!web) return;
    const all = [targets].flat();
    await all[0].evaluate((el) => el.scrollIntoView({ block: "center" }));
    await settle();
    // A section ends at its content, without the room and hairline under it
    const boxes = await Promise.all(
      all.map((t) =>
        t.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const under =
            el.tagName === "SECTION"
              ? parseFloat(style.paddingBottom) +
                parseFloat(style.borderBottomWidth)
              : 0;
          return { x, y, width, height: height - under };
        }),
      ),
    );
    const view = await page.evaluate(() => [innerWidth, innerHeight]);
    top ??= (await titleBar.boundingBox()).height;
    const x = Math.max(0, left ?? Math.min(...boxes.map((b) => b.x)) - pad);
    const y = Math.max(top, Math.min(...boxes.map((b) => b.y)) - pad);
    const right = Math.min(
      view[0],
      width
        ? Math.min(...boxes.map((b) => b.x)) + width + pad
        : Math.max(...boxes.map((b) => b.x + b.width)) + pad,
    );
    const bottom = Math.min(
      view[1],
      Math.max(...boxes.map((b) => b.y + b.height)) + pad,
    );
    // Only the top dialog on its backdrop, without the page or the dialog
    // under it peeking out at the edges. Visibility is inherited, so the
    // backdrop can show while the rest is hidden, wherever it renders.
    const hid = await page.evaluate(() => {
      const top = [...document.querySelectorAll('[role="dialog"]')].at(-1);
      if (!top) return false;
      document.body.style.visibility = "hidden";
      top.parentElement.style.visibility = "visible";
      return true;
    });
    await ready?.();
    await page.screenshot({
      path: join(docs, `${name}.png`),
      clip: { x, y, width: right - x, height: bottom - y },
    });
    if (hid) {
      await page.evaluate(() => {
        document.body.style.visibility = "";
        for (const el of document.querySelectorAll('[role="dialog"]')) {
          el.parentElement.style.visibility = "";
        }
      });
    }
  };
  // Answers the next file picker with this file
  const pick = (file) =>
    app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, file);

  await page.getByRole("heading", { name: tr("Dashboard") }).waitFor();
  // A new data folder opens the first-start dialog, then the tour, which
  // cover the window: Escape skips the one and closes the other
  for (let i = 0; i < 3 && (await dialog.first().isVisible()); i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  await dialog.waitFor({ state: "detached" });

  // The overlay server and alerts, through IPC as e2e/app.spec.ts does: the
  // Settings switch asks first, and the Alerts page says when they are off
  await page.evaluate(() => {
    const api = Reflect.get(globalThis, "api");
    api.emit("app:settings:set:server", { enabled: true });
    api.emit("app:home:activefeatures", { alerts: true });
  });

  // Overlays
  await open(tr("Overlays"), tr("Overlays"));
  await page.getByRole("button", { name: tr("Official overlays") }).click();
  await page.getByRole("heading", { name: tr("Official overlays") }).waitFor();
  for (const name of ["Gift Jar", "Top Likes"]) {
    const install = card(name).getByRole("button", { name: tr("Install") });
    await install.click();
    await install.waitFor({ state: "detached" });
  }
  await page.waitForTimeout(3000);
  await crop("overlays-official", card("Like Fountain"));
  await page.getByTitle(tr("Back to Overlays")).click();
  await page.getByRole("heading", { name: tr("Overlays") }).waitFor();
  // The jar fills only while its card is pointed at, and needs this long to
  // look like one
  await card("Gift Jar").hover();
  await page.waitForTimeout(30_000);
  await shoot("overlays");
  await crop("overlays-gallery", [card("Gift Jar"), card("Top Likes")]);
  await crop("overlays-card", card("Gift Jar"));
  await card("Gift Jar")
    .getByRole("button", { name: tr("Customize") })
    .click();
  await dialog.waitFor();
  await page.waitForTimeout(3000);
  await crop("overlays-customize", dialog);
  await dialog.getByRole("button", { name: tr("Cancel") }).click();
  await dialog.waitFor({ state: "detached" });

  // Alerts
  await open(tr("Alerts"), tr("Alerts"));
  const media = join(home, "tokio-logo.png");
  copyFileSync(join(repo, "resources", "icon.png"), media);
  const alerts = [
    {
      name: "Thank followers",
      trigger: "Follow",
      speak: "Thanks for the follow, {username}!",
    },
    {
      name: "Big gifts",
      trigger: "Gift",
      sound: "Cash register",
      hz: 440,
      cut: ["0.2", "1.3"],
      media,
      gifts: ["Rose", "Galaxy"],
      coins: "100",
      role: "Moderators",
    },
    {
      name: "Hype",
      trigger: "Chat",
      sound: "Airhorn",
      hz: 523,
      keyword: "hype",
    },
    { name: "Shares", trigger: "Share", sound: "Applause", hz: 659 },
    {
      name: "Regulars",
      trigger: "Member join",
      sound: "Doorbell",
      hz: 784,
      user: "@regular.viewer",
    },
  ];
  // The alert's editor, and the picker over it
  const editor = dialog.first();
  const picker = dialog.last();
  const dialogsOpen = (count) =>
    page.waitForFunction(
      (n) => document.querySelectorAll('[role="dialog"]').length === n,
      count,
    );
  for (const alert of alerts) {
    await page
      .getByRole("button", { name: tr("Add alert") })
      .first()
      .click();
    // A new alert goes to the end of the list
    await page.getByTitle(tr("Edit alert")).last().click();
    await editor
      .getByRole("textbox", { name: tr("Name") })
      .fill(say(alert.name));
    await editor.getByRole("combobox", { name: tr("Event") }).click();
    await page
      .getByRole("option", { name: tr(alert.trigger), exact: true })
      .click();

    // The minimum shows only for any gift, before the gifts are picked
    if (alert.coins) {
      await editor
        .getByRole("spinbutton", { name: tr("Worth at least") })
        .fill(alert.coins);
      await editor.getByRole("checkbox", { name: tr(alert.role) }).check();
      await crop("alerts-trigger", editor);
    }
    if (alert.gifts) {
      await editor
        .getByRole("button", { name: tr("Any gift"), exact: true })
        .click();
      for (const gift of alert.gifts) {
        await picker.getByTitle(gift, { exact: true }).click();
      }
      await picker
        .getByRole("combobox")
        .filter({ hasText: tr("Any price") })
        .click();
      await page
        .getByRole("option", { name: tr("At least"), exact: true })
        .click();
      await picker.getByLabel(tr("Coins"), { exact: true }).fill("1000");
      await page.waitForTimeout(1500);
      await crop("alerts-gifts", picker);
      await picker.getByRole("button", { name: tr("Done") }).click();
      await dialogsOpen(1);
    }
    if (alert.keyword) {
      await editor.getByPlaceholder(tr("Any message")).fill(alert.keyword);
    }
    if (alert.user) {
      await editor.getByPlaceholder(tr("Anyone")).fill(alert.user);
    }

    await editor.getByRole("tab", { name: tr("Sound") }).click();
    await editor.getByRole("button", { name: tr("Choose sound...") }).click();
    if (alert.speak) {
      await picker.getByRole("tab", { name: tr("Text-to-speech") }).click();
      await picker
        .getByPlaceholder(tr("Type what to say..."))
        .fill(say(alert.speak));
      await picker
        .getByRole("button", { name: tr("Use text-to-speech") })
        .click();
    } else {
      await pick(tone(join(home, `${alert.sound}.wav`), alert.hz));
      await picker.getByRole("button", { name: tr("Browse file...") }).click();
    }
    await dialogsOpen(1);
    if (alert.cut) {
      const [start, end] = alert.cut;
      await editor
        .getByRole("spinbutton", { name: tr("Start", "alerts.cut.start") })
        .fill(start);
      await editor
        .getByRole("spinbutton", { name: tr("End", "alerts.cut.end") })
        .fill(end);
      await crop("alerts-cut", editor);
    }

    if (alert.media) {
      await editor.getByRole("tab", { name: tr("Image or video") }).click();
      await editor
        .getByRole("button", { name: tr("Choose a file...") })
        .click();
      await pick(alert.media);
      await picker.getByRole("button", { name: tr("Browse file...") }).click();
      await dialogsOpen(1);
      await crop("alerts-media", editor);
    }
    await editor.getByRole("button", { name: tr("Done") }).click();
    await dialog.waitFor({ state: "detached" });
  }
  await shoot("alerts");
  await crop("alerts-queue", section(tr("Alerts")), { width: 640 });
  // The list of alerts
  await crop(
    "alerts",
    page.getByTitle(tr("Edit alert")).first().locator("xpath=ancestor::div[2]"),
  );
  // The pickers, over the editors of the gift and follow alerts
  await page.getByTitle(tr("Edit alert")).nth(1).click();
  await editor.getByRole("tab", { name: tr("Sound") }).click();
  await editor.getByRole("button", { name: tr("Change...") }).click();
  await crop("alerts-sounds", picker);
  await picker.getByRole("button", { name: tr("Cancel") }).click();
  await editor.getByRole("button", { name: tr("Done") }).click();
  await page.getByTitle(tr("Edit alert")).first().click();
  await editor.getByRole("tab", { name: tr("Sound") }).click();
  await editor.getByRole("button", { name: tr("Change...") }).click();
  await picker.getByRole("tab", { name: tr("Text-to-speech") }).click();
  await crop("alerts-tts", picker);
  await picker.getByRole("button", { name: tr("Cancel") }).click();
  await editor.getByRole("button", { name: tr("Done") }).click();
  await dialog.waitFor({ state: "detached" });

  // Main's voice engines as the TTS page gets them, kept for the clone
  // dialog's shot
  await page.evaluate(() =>
    Reflect.get(globalThis, "api").on("app:settings:res:voice-keys", (res) => {
      globalThis.__voiceKeys = res;
    }),
  );

  // Text-to-speech: pick a voice, then show the list around it
  await open(tr("TTS"), tr("Voice"));
  const voice = page
    .getByRole("group", { name: tr("Voice selection") })
    .getByRole("button");
  await voice.click();
  await dialog.getByPlaceholder(tr("Search voices...")).fill("Jenny");
  await dialog.getByTitle("Jenny", { exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await voice.click();
  await dialog.getByTitle("Jenny", { exact: true }).waitFor();
  await shoot("text-to-speech");
  await crop("tts-voices", dialog);
  await dialog.getByRole("button", { name: tr("Cancel") }).click();
  await page
    .getByPlaceholder(tr("Type a message to hear it..."))
    .fill(say("brb, getting a drink"));
  await crop("tts-voice", body(tr("Voice")));
  // Clone a voice shows once an engine that clones has a key: made-up keys
  // for two, in the reply the page reads them from, so main never gets them
  const keys = await page.evaluate(() => globalThis.__voiceKeys);
  await push("app:settings:res:voice-keys", {
    ...keys,
    engines: keys.engines.map((engine) =>
      ["ElevenLabs", "FishAudio"].includes(engine.id)
        ? { ...engine, key: "made-up" }
        : engine,
    ),
  });
  await page.getByRole("button", { name: tr("Clone a voice") }).click();
  await dialog
    .getByRole("textbox", { name: tr("Name", "tts.cloneVoice.name") })
    .fill(say("My voice"));
  await pick(tone(join(home, say("my-voice.wav")), 330));
  await dialog.getByRole("button", { name: tr("Add files") }).click();
  await dialog.getByText(say("my-voice.wav"), { exact: true }).waitFor();
  await dialog
    .getByRole("checkbox", {
      name: tr(en["tts.cloneVoice.consent"], "tts.cloneVoice.consent"),
    })
    .check();
  await crop("tts-clone", dialog);
  await dialog.getByRole("button", { name: tr("Cancel") }).click();
  await dialog.waitFor({ state: "detached" });
  await push("app:settings:res:voice-keys", keys);
  // Special users, on voices of two engines
  for (const [handle, name] of [
    ["@lucia.lima", "Dalia"],
    ["@marco_gamer", "Jessie"],
  ]) {
    await page.getByTitle(tr("Add user")).click();
    await page.getByPlaceholder(tr("@handle")).last().fill(handle);
    // A new user starts with the page's voice
    await body(tr("Special users"))
      .getByRole("button", { name: /^Jenny/ })
      .click();
    await dialog.getByPlaceholder(tr("Search voices...")).fill(name);
    await dialog.getByTitle(name, { exact: true }).click();
    await dialog.waitFor({ state: "detached" });
  }
  await crop("tts-special-users", body(tr("Special users")));
  // Format waits for chat translation, in Settings below
  const replacements = [
    ["brb", "be right back"],
    ["gg", "good game"],
  ].map((pair) => pair.map(say));
  for (const [word, sound] of replacements) {
    await page.getByTitle(tr("Add replacement")).click();
    await page
      .getByPlaceholder(tr("Word to replace (e.g. 'brb')"))
      .last()
      .fill(word);
    await page
      .getByPlaceholder(tr("How it sounds (e.g. 'be right back')"))
      .last()
      .fill(sound);
  }
  await crop("tts-replacements", body(tr("Replacements")));
  await section(tr("Permissions"))
    .getByRole("checkbox", { name: tr("Use allow and block lists") })
    .check();
  await section(tr("Permissions"))
    .getByRole("group", { name: new RegExp(`^${tr("Block list")}`) })
    .getByRole("textbox")
    .fill("@spam.account");
  await crop("tts-permissions", body(tr("Permissions")));
  await page
    .getByPlaceholder(tr("word1, word2, word3..."))
    .fill("spoiler, spam");
  await crop("tts-protection", body(tr("Protection")));

  // Music
  await open(tr("Music"), tr("Controls"));
  await crop("music-provider", section(tr("Provider")), { width: 560 });
  // Spotify's Client ID field, then back to YouTube for Home's shots
  await page.getByRole("tab", { name: "Spotify" }).click();
  await page.waitForTimeout(500);
  await crop("music-spotify", section(tr("Provider")), { width: 680 });
  await page.getByRole("tab", { name: "YouTube" }).click();
  await crop("music-commands", section(tr("Controls")), { width: 600 });
  await section(tr("Protection"))
    .getByRole("checkbox", { name: tr("One request per viewer") })
    .check();
  await crop("music-protection", body(tr("Protection")));

  // A page opened from another one, a game's card or a tool's row. Its
  // heading's name starts with the back button's title, so it's found by how
  // it ends.
  const toolHeading = (name) =>
    page.getByRole("heading", {
      name: new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    });
  const openFrom = async (list, name) => {
    await open(list, list);
    await page
      .getByRole("main")
      .getByRole("link", { name, exact: true })
      .click();
    await toolHeading(name).waitFor();
  };
  const toolSection = (name) =>
    page.locator("section").filter({ has: toolHeading(name) });

  // Games: no game to join, so push what main would. Waiting shows the
  // setup, connected the actions.
  await open(tr("Games"), tr("Games"));
  // The cards' drawings, for the website's own cards: a file each, with the
  // colors the app's tokens give them
  if (web && english) {
    const drawings = join(website, "src", "assets", "games");
    mkdirSync(drawings, { recursive: true });
    const cards = page.getByRole("main").locator('a[href*="/games/"]');
    for (const link of await cards.all()) {
      const id = (await link.getAttribute("href")).split("/").pop();
      const svg = await link.locator("svg").evaluate((el) => {
        const hex = (color) => {
          const mixed = color.startsWith("color(srgb ");
          const [r, g, b] = color.match(/[\d.]+(e-\d+)?/g).map(Number);
          return [r, g, b].reduce(
            (all, c) =>
              all +
              Math.round(mixed ? c * 255 : c)
                .toString(16)
                .padStart(2, "0"),
            "#",
          );
        };
        const copy = el.cloneNode(true);
        const drawn = el.querySelectorAll("[class]");
        copy.querySelectorAll("[class]").forEach((shape, i) => {
          const { fill, stroke, strokeWidth, opacity } = getComputedStyle(
            drawn[i],
          );
          shape.removeAttribute("class");
          shape.setAttribute("fill", fill === "none" ? fill : hex(fill));
          if (stroke !== "none") {
            shape.setAttribute("stroke", hex(stroke));
            shape.setAttribute("stroke-width", parseFloat(strokeWidth));
          }
          if (opacity !== "1") shape.setAttribute("opacity", opacity);
        });
        for (const name of ["class", "aria-hidden", "focusable"]) {
          copy.removeAttribute(name);
        }
        copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        return copy.outerHTML;
      });
      writeFileSync(join(drawings, `${id}.svg`), `${svg}\n`);
    }
  }
  await openFrom(tr("Games"), "Minecraft");
  const games = (state) => ({
    success: true,
    data: {
      settings: {
        minecraft: { enabled: true },
        ...Object.fromEntries(
          MOD_GAMES.map(({ id }) => [id, { enabled: false }]),
        ),
        roblox: { enabled: false },
      },
      status: {
        minecraft: { state },
        ...Object.fromEntries(
          MOD_GAMES.map(({ id }) => [id, { state: "off" }]),
        ),
        roblox: { state: "off", games: {} },
      },
    },
  });
  await push("app:games:res:games", games("waiting"));
  // One made-up network address per edition, as in Settings, keeping each
  // first command's caret
  for (const [edition, command] of [
    ["Bedrock", "/connect 192.168.1.20:37892"],
    ["Java", "/tokio connect 192.168.1.20:37892"],
  ]) {
    const copies = toolSection("Minecraft").getByTitle(
      tr(`Copy the ${edition} command`, "games.minecraft.copyCommand", {
        edition,
      }),
    );
    await copies.first().waitFor();
    await copies.evaluateAll((buttons, command) => {
      buttons.slice(1).forEach((button) => button.remove());
      buttons[0].querySelector("span").firstChild.nodeValue = command;
    }, command);
  }
  // Each edition's column, short of the gap between them
  for (const edition of ["Bedrock", "Java"]) {
    await crop(
      `games-connect-${edition.toLowerCase()}`,
      toolSection("Minecraft")
        .getByRole("heading", { name: `${edition} Edition` })
        .locator(".."),
      { pad: 16 },
    );
  }

  await push("app:games:res:games", games("connected"));
  const actions = section(tr("Actions"));
  // From scratch, not one of the ready-made
  const addAction = async (list) => {
    await list.getByRole("button", { name: tr("Add action") }).click();
    await dialog
      .getByRole("button", { name: tr("Start from scratch") })
      .click();
    await dialog.waitFor({ state: "detached" });
  };
  await addAction(actions);
  await page
    .getByRole("textbox", { name: tr("Name"), exact: true })
    .fill("{username}");
  await addAction(actions);
  await page
    .getByRole("combobox", { name: tr("Trigger") })
    .last()
    .click();
  await page.getByRole("option", { name: tr("Gift"), exact: true }).click();
  await page
    .getByRole("combobox", { name: tr("Step") })
    .last()
    .click();
  const command = tr("Command", "games.steps.command");
  await page.getByRole("option", { name: command, exact: true }).click();
  await page
    .getByRole("textbox", { name: command })
    .fill(say("say {username} sent {count} {gift}"));
  await crop("games-actions", actions);

  // The gift action on a Rose. Exact: each row's trash is named after its
  // action, "Remove Any gift".
  await actions
    .getByRole("button", { name: tr("Any gift"), exact: true })
    .click();
  await dialog.getByTitle("Rose", { exact: true }).click();
  await dialog.getByRole("button", { name: tr("Done") }).click();
  await dialog.waitFor({ state: "detached" });
  // The overlay's editor: each action with a picture browsed into the
  // library (pixel art drawn for these shots) and a name
  const inMinecraft = { game: "Minecraft" };
  await page.getByRole("button", { name: tr("Edit overlay") }).click();
  const preview = page.getByRole("group", { name: tr("Overlay preview") });
  await preview.waitFor();
  const pictures = join(import.meta.dirname, "pictures");
  for (const [index, [file, name]] of [
    ["zombie.png", "Zombie"],
    ["tnt.png", "TNT"],
  ].entries()) {
    await page
      .locator("[data-action]")
      .nth(index)
      .locator("button[aria-pressed]")
      .first()
      .click();
    await pick(join(pictures, file));
    await page
      .getByRole("group", { name: tr("Picture") })
      .getByRole("button")
      .click();
    await dialog.getByRole("button", { name: tr("Browse files...") }).click();
    await dialog.getByRole("button", { name: tr("Done") }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("textbox", { name: tr("Name"), exact: true })
      .fill(name);
  }
  // The last action's settings still open beside the stage
  await crop(
    "games-overlay",
    toolSection(tr("{game} overlay", undefined, inMinecraft)),
  );
  // The overlay with the world around it in each look, then as before. Its
  // radios are hidden under their drawings.
  await page.getByRole("main").getByTitle(tr("Close"), { exact: true }).click();
  const drawn = preview.locator(".games");
  const look = (name) =>
    page.getByRole("radio", { name: tr(name) }).check({ force: true });
  await crop("games-preview", drawn, { pad: 32 });
  await look("Sticker");
  await crop("games-preview-sticker", drawn, { pad: 32 });
  await look("Arrow");
  await look("Horizontal");
  // As wide as the stage, whose own margin this is
  await crop("games-preview-horizontal", drawn, { pad: 16 });
  await look("Vertical");
  // The README's: the actions, and the overlay that shows them under them
  await page
    .getByTitle(tr("Back to {game}", undefined, inMinecraft), { exact: true })
    .click();
  await push("app:games:res:games", games("connected"));
  await actions.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shoot("games");

  // A test of the follow action, once it has three steps: no game answers,
  // so push the replies Bedrock gives. Its anvil can't drop under a roof.
  const follow = actions.getByRole("listitem").first();
  for (const [index, kind] of [
    [1, "Give item"],
    [2, "Hazard"],
  ]) {
    await follow.getByRole("button", { name: tr("Add step") }).click();
    await follow
      .getByRole("combobox", { name: tr("Step") })
      .nth(index)
      .click();
    await page.getByRole("option", { name: tr(kind), exact: true }).click();
  }
  await follow
    .getByRole("spinbutton", { name: tr("Amount") })
    .nth(1)
    .fill("3");
  await follow.getByRole("combobox", { name: tr("Hazard") }).click();
  await page
    .getByRole("option", { name: tr("Anvil drop"), exact: true })
    .click();
  // Main would answer that no game is connected, so it doesn't get the
  // request. The row takes only the reply with its request's number, the
  // window's first.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeAllListeners("app:games:test");
  });
  await follow
    .getByRole("button", { name: tr("Test", "common.test"), exact: true })
    .click();
  await push("app:games:res:test", {
    success: true,
    request: 1,
    results: [
      {
        command: 'summon zombie "Cosmic Gamer" ~ ~ ~',
        ok: true,
        message: say("Object successfully summoned"),
      },
      {
        command: "give @p diamond 3",
        ok: true,
        message: say("Gave Diamond * 3 to Steve"),
      },
      {
        command: "setblock ~ ~20 ~ anvil keep",
        ok: false,
        message: say("The block couldn't be placed"),
      },
    ],
  });
  await crop("games-test", follow, { pad: 12 });

  // The mod games: the mod's row before it's installed, whatever this
  // computer has, then two actions of each
  // A long list draws only what shows, so the arrows bring the option in
  const pickOption = async (combobox, name) => {
    await combobox.click();
    const option = page.getByRole("option", { name, exact: true });
    for (let i = 0; i < 130 && !(await option.isVisible()); i++) {
      await combobox.press("ArrowDown");
    }
    await option.click();
  };
  for (const { name, id, follow, gift, onGift } of MOD_GAMES) {
    await openFrom(tr("Games"), name);
    // Main's own answer comes first
    const row = toolSection(name);
    await row.locator('[class*="_mod_"], ol').first().waitFor();
    await push("app:games:res:mods", {
      success: true,
      data: [
        {
          game: id,
          state: "install",
          folder: `C:\\Games\\${name}`,
          installed: null,
          minecraft: null,
          latest: { game: id, version: "0.1.0", url: "", size: 1, sha256: "" },
        },
      ],
    });
    await crop(`${id}-setup`, row);
    const list = section(tr("Actions"));
    const actionIn = (item) =>
      item
        .getByRole("combobox", { name: tr("Action", "games.modStep.action") })
        .last();
    const nameOf = (action) =>
      tr(action, `mods.games.${id}.actions.${ACTION_IDS[action]}`);
    // What every game's Add action offers
    if (id === "peak") {
      await list.getByRole("button", { name: tr("Add action") }).click();
      await crop("games-ready", dialog);
      await dialog.getByRole("button", { name: tr("Cancel") }).click();
      await dialog.waitFor({ state: "detached" });
    }
    for (const [index, { action, amount }] of [follow, onGift].entries()) {
      await addAction(list);
      const added = list.locator("ul > li").nth(index);
      if (index === 1) {
        await pickOption(
          added.getByRole("combobox", { name: tr("Trigger") }),
          tr("Gift"),
        );
        await added
          .getByRole("button", { name: tr("Any gift"), exact: true })
          .click();
        await dialog.getByTitle(gift, { exact: true }).click();
        await dialog.getByRole("button", { name: tr("Done") }).click();
        await dialog.waitFor({ state: "detached" });
      }
      await pickOption(actionIn(added), nameOf(action));
      if (amount) await added.getByRole("spinbutton").fill(amount);
    }
    await crop(`${id}-actions`, list);
    // One action alone, with a second step, for what every game shares
    if (id === "peak") {
      const last = list.locator("ul > li").nth(1);
      await last.getByRole("button", { name: tr("Add step") }).click();
      await pickOption(actionIn(last), nameOf("Shake the camera"));
      await last.getByRole("spinbutton").fill("10");
      await crop("games-action", last, { pad: 12 });
    }
  }

  const tool = (name) => openFrom(tr("Tools"), name);

  // Countdown
  await tool(tr("Countdown"));
  await page
    .getByRole("group", {
      name: `${tr("Title", "tools.look.titleField")} ${tr("(optional)")}`,
    })
    .getByRole("textbox")
    .fill("Subathon");
  await toolHeading(tr("Countdown")).scrollIntoViewIfNeeded();
  await page
    .getByRole("button", {
      name: tr("Start", "tools.countdown.start"),
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: tr("Add"), exact: true }).click();
  await page.waitForTimeout(1500);
  // Clicking Add can scroll the page, by a different amount each run: the
  // README's shot starts at the top
  await page.getByRole("main").evaluate((main) => main.scrollTo(0, 0));
  await shoot("countdown-timer");
  await crop("timer-preview", page.getByRole("timer").locator(".."));
  // The controls, under the preview timer-preview shows
  const timer = toolSection(tr("Countdown")).locator('[class*="section_body"]');
  await crop(
    "timer-controls",
    [
      timer.locator('[class*="timer_bar"]'),
      timer.getByText(tr("Pause when the LIVE ends or disconnects")),
    ],
    { pad: 16 },
  );
  await crop("timer-time-added", body(tr("Time added")));
  await toggle(
    page.getByRole("checkbox", {
      name: tr("Show the triggers, one at a time"),
    }),
  );
  await crop("timer-look", body(tr("Look", "tools.look.title")));

  // Polls and giveaways, on a profile with TikTok and Twitch for the
  // platform tabs: TikTok's gifts per option and Twitch's Bits, then the
  // poll running with the votes main would send, and its look; a
  // giveaway's setup and its elimination playing; the wheel's segments,
  // spins and a result
  const saved = join(home, ".tokio", "profiles");
  const profileFile = () => join(saved, readdirSync(saved)[0]);
  const { platforms } = JSON.parse(readFileSync(profileFile(), "utf8"));
  await page.evaluate(() =>
    window.api.emit("app:home:set:platforms", {
      platforms: ["tiktok", "twitch"],
    }),
  );
  await tool(tr("Polls and giveaways", "polls.page.title"));
  const startsWith = (text) =>
    new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`)}`);
  await page
    .getByPlaceholder(tr("Which game next?", "polls.setup.questionPlaceholder"))
    .fill(say("Which game next?"));
  const pollOptions = ["Minecraft", "Roblox", "Fortnite"];
  for (const [at, text] of pollOptions.entries()) {
    if (at >= 2) {
      await page
        .getByRole("button", {
          name: tr("Add an option", "polls.setup.addOption"),
        })
        .click();
    }
    await page
      .getByRole("textbox", {
        name: tr("Option {number}", "polls.overlay.option", { number: at + 1 }),
        exact: true,
      })
      .fill(text);
  }
  const voting = page.getByRole("group", {
    name: tr("How viewers vote", "polls.setup.votes"),
    exact: true,
  });
  await voting
    .getByRole("radio", {
      name: startsWith(tr("Sending only", "polls.setup.votesGifts")),
    })
    .check();
  const optionGifts = async (option, names) => {
    await voting
      .getByRole("group", { name: option, exact: true })
      .getByRole("button")
      .first()
      .click();
    for (const name of names) {
      await dialog
        .getByPlaceholder(
          tr("Search gifts...", "components.gifts.searchPlaceholder"),
        )
        .fill(name);
      await dialog.getByTitle(name, { exact: true }).first().click();
    }
    await dialog
      .getByRole("button", { name: tr("Done", "common.done") })
      .click();
  };
  await optionGifts("Minecraft", ["Rose", "Finger Heart"]);
  await optionGifts("Roblox", ["Lion"]);
  await optionGifts("Fortnite", ["Ice Cream Cone"]);
  const giftVotes = (gift, number) =>
    voting.getByRole("spinbutton", {
      name: tr(
        "Votes for each {gift} for option {number}",
        "polls.setup.optionGiftVotes",
        { gift, number },
      ),
    });
  await giftVotes("Finger Heart", 1).fill("5");
  await giftVotes("Lion", 2).fill("100");
  await crop("polls-tiktok", voting);
  await voting.getByRole("tab", { name: "Twitch", exact: true }).click();
  await voting
    .getByRole("radio", {
      name: startsWith(tr("Typing and sending", "polls.setup.votesBoth")),
    })
    .check();
  await voting
    .getByRole("spinbutton", { name: tr("Bits", "polls.setup.amount.bit") })
    .fill("100");
  await crop("polls-twitch", voting);
  // From the options, so the result's time fits in the window
  await crop("polls-setup", [
    page.getByRole("group", {
      name: tr("Options", "polls.setup.options"),
      exact: true,
    }),
    page.getByRole("group", {
      name: tr("Result", "polls.setup.result"),
      exact: true,
    }),
  ]);
  // The page autosaves 300 ms after a change
  await page.waitForTimeout(1000);
  const polls = JSON.parse(readFileSync(profileFile(), "utf8")).polls;
  const votesSoFar = [18, 34, 9];
  await push("app:tools:res:polls", {
    success: true,
    data: {
      settings: polls,
      state: {
        poll: {
          id: "screenshots",
          question: polls.poll.question,
          modes: Object.fromEntries(
            ["tiktok", "twitch", "youtube", "kick"].map((p) => [
              p,
              polls.poll[p].mode,
            ]),
          ),
          help: null,
          tiktok: polls.poll.tiktok.counts,
          tiktokGifts: [],
          options: polls.poll.options.map((option, at) => ({
            text: option.text,
            gifts: option.gifts.map((g) => g.gift),
            color: null,
            count: votesSoFar[at],
          })),
          sort: false,
          remaining: 42_000,
          ended: false,
        },
        giveaway: null,
        wheel: null,
        results: [],
      },
      winners: [],
    },
  });
  await crop("polls-running", body(tr("Poll", "polls.page.tabPoll")));
  await page
    .getByRole("tab", { name: tr("Look", "polls.page.tabLook"), exact: true })
    .click();
  // From the preview's own tabs, not its sticky wrapper, which reaches up to
  // the page's
  await crop("polls-look", [
    page.getByRole("tablist", {
      name: tr("Preview", "polls.look.preview"),
      exact: true,
    }),
    section(tr("Colors", "polls.look.colors")),
  ]);

  // A giveaway drawn by eliminations, its setup, then the draw playing as
  // main would push it, about half its entrants knocked out
  // The page's own tabs: Look's preview has tabs of the same names
  const pollsTab = (name, key) =>
    page
      .getByRole("tablist", {
        name: tr("Polls and giveaways", "polls.page.title"),
        exact: true,
      })
      .getByRole("tab", { name: tr(name, key), exact: true })
      .click();
  await pollsTab("Giveaway", "polls.page.tabGiveaway");
  await page
    .getByRole("group", {
      name: tr("Prize", "polls.giveaway.prize"),
      exact: true,
    })
    .getByRole("textbox")
    .fill(say("Signed jersey"));
  await page
    .getByRole("group", {
      name: tr("Winners", "polls.giveaway.winners"),
      exact: true,
    })
    .getByRole("spinbutton")
    .fill("2");
  await page
    .getByRole("checkbox", {
      name: tr("Past winners can't join", "polls.giveaway.skipWinners"),
    })
    .check();
  await page
    .getByRole("radio", {
      name: tr("Eliminations", "polls.giveaway.draws.eliminations"),
    })
    .check();
  await crop("giveaways-setup", body(tr("Setup", "polls.setup.title")));
  await crop(
    "giveaways-draw",
    body(tr("The draw", "polls.giveaway.drawLabel")),
  );
  await page.waitForTimeout(1000);
  const drawSettings = JSON.parse(readFileSync(profileFile(), "utf8")).polls;
  const entrants = [
    "Leo",
    "Maya",
    "Sunny Fox",
    "Pixel Panda",
    "Ana",
    "Kai",
    "Noor",
    "Theo",
    "Jules",
    "Mika",
    "Sora",
    "Lía",
    "Bruno",
    "Valen",
    "Rafa",
    "Iker",
    "Nina",
    "Zoe",
    "Hugo",
    "Emma",
    "Dani",
    "Uri",
    "Vera",
    "Yuki",
  ].map((name) => ({ name, picture: "", platform: "tiktok" }));
  const picks = [4, 17];
  // A knockout order main would draw, the same every run
  const knockouts = entrants
    .map((_, at) => at)
    .filter((at) => !picks.includes(at))
    .sort((a, b) => ((a * 7) % 24) - ((b * 7) % 24));
  await push("app:tools:res:polls", {
    success: true,
    data: {
      settings: drawSettings,
      state: {
        poll: null,
        giveaway: {
          id: "screenshots",
          prize: drawSettings.giveaway.prize,
          keyword: drawSettings.giveaway.keyword,
          phase: "drawing",
          entrants: 128,
          help: null,
          joins: [],
          shown: entrants,
          picks,
          out: knockouts,
          pool: 128,
          winners: picks.map((at) => entrants[at]),
          draw: "eliminations",
          drawId: "screenshots",
          drawn: [0, 1],
          elapsed: 3000,
          drawMs: drawSettings.giveaway.draw_seconds * 1000,
          remaining: null,
        },
        wheel: null,
        results: [],
      },
      winners: [],
    },
  });
  await crop(
    "giveaways-running",
    body(tr("Giveaway", "polls.page.tabGiveaway")),
  );

  // The wheel: its segments and spins, then shown with a result in
  await pollsTab("Wheel", "polls.page.tabWheel");
  await page
    .getByRole("group", { name: tr("Title", "polls.wheel.title"), exact: true })
    .getByRole("textbox")
    .fill(say("Dare wheel"));
  const wheelSegments = [
    ["Sing a song", ""],
    ["10 push-ups", ""],
    ["Talk in an accent", "2"],
    ["Eat a lemon", ""],
    ["Dance for 30 s", ""],
    ["Jackpot dare", "0.3"],
  ];
  for (const [at, [text, chance]] of wheelSegments.entries()) {
    if (at >= 4) {
      await page
        .getByRole("button", {
          name: tr("Add a segment", "polls.wheel.addSegment"),
        })
        .click();
    }
    const number = at + 1;
    await page
      .getByRole("textbox", {
        name: tr("Segment {number}", "polls.wheel.segment", { number }),
        exact: true,
      })
      .fill(say(text));
    if (chance) {
      await page
        .getByRole("spinbutton", {
          name: tr("Segment {number}'s chance", "polls.wheel.chance", {
            number,
          }),
        })
        .fill(chance);
    }
  }
  await crop("wheel-segments", body(tr("Segments", "polls.wheel.segments")));
  await page
    .getByRole("checkbox", {
      name: tr("Spin with a chat command", "polls.wheel.commandOn"),
    })
    .check();
  const sends = page.getByRole("group", {
    name: tr("What viewers send", "polls.wheel.sends"),
    exact: true,
  });
  await sends.getByRole("button").first().click();
  for (const name of ["Rose", "Doughnut"]) {
    await dialog
      .getByPlaceholder(
        tr("Search gifts...", "components.gifts.searchPlaceholder"),
      )
      .fill(name);
    await dialog.getByTitle(name, { exact: true }).first().click();
  }
  await dialog.getByRole("button", { name: tr("Done", "common.done") }).click();
  await sends
    .getByRole("spinbutton", {
      name: tr("Spins for each {gift}", "polls.wheel.giftSpins", {
        gift: "Doughnut",
      }),
    })
    .fill("3");
  await crop("wheel-spins", body(tr("Spins", "polls.wheel.spins")));
  await page.waitForTimeout(1000);
  const wheelSettings = JSON.parse(readFileSync(profileFile(), "utf8")).polls;
  // The setup's colors by place, as the app gives them
  const placeColors = [
    "#f43f5e",
    "#3b82f6",
    "#f59e0b",
    "#22c55e",
    "#a855f7",
    "#06b6d4",
  ];
  const segments = wheelSettings.wheel.segments.map((segment, at) => ({
    text: segment.text,
    chance: segment.chance,
    color: segment.color ?? placeColors[at % placeColors.length],
  }));
  const maya = { name: "Maya", picture: "", platform: "tiktok" };
  const doughnut = wheelSettings.wheel.tiktok.at(-1).gift;
  await push("app:tools:res:polls", {
    success: true,
    data: {
      settings: wheelSettings,
      state: {
        poll: null,
        giveaway: null,
        wheel: {
          id: "screenshots",
          title: wheelSettings.wheel.title,
          segments,
          command: wheelSettings.wheel.command.keyword,
          gifts: wheelSettings.wheel.tiktok.map((g) => g.gift),
          sends: [],
          reward: "",
          help: null,
          spin: {
            id: "screenshots",
            at: 2,
            by: maya,
            via: "gift",
            gift: doughnut,
            elapsed: 6500,
          },
          waiting: 2,
          spinMs: 6000,
          resultMs: 4000,
          away: false,
        },
        results: [
          {
            text: segments[2].text,
            by: maya,
            via: "gift",
            gift: doughnut,
            at: evening,
          },
          {
            text: segments[0].text,
            by: { name: "Kai", picture: "", platform: "twitch" },
            via: "command",
            gift: null,
            at: evening - 40_000,
          },
          {
            text: segments[4].text,
            by: null,
            via: "button",
            gift: null,
            at: evening - 95_000,
          },
        ],
      },
      winners: [],
    },
  });
  await crop("wheel-running", body(tr("Wheel", "polls.page.tabWheel")));
  await page.evaluate(
    (platforms) => window.api.emit("app:home:set:platforms", { platforms }),
    platforms,
  );

  // Overlay Studio: a likes banner and a follow alert, each a group, and the
  // logo the alerts' Media tab browsed
  await open(tr("Overlay Studio"), tr("Overlay Studio"));
  await page
    .getByRole("button", { name: tr("New overlay"), exact: true })
    .click();
  // An empty Elements list has no height, so the editor's + button says it's
  // open
  await page
    .getByRole("button", { name: tr("Add a group or an element") })
    .waitFor();
  const elementList = page.getByRole("list", {
    name: tr("Elements"),
    exact: true,
  });
  const studioGroup = (name, key) =>
    page.getByRole("group", { name: tr(name, key), exact: true });
  const studioNumber = (name, key) =>
    studioGroup(name, key).getByRole("spinbutton");
  // Filling a field scrolls the settings to it, and a crop would then cut a
  // heading in half
  const panelsToTop = () =>
    page.evaluate(() => {
      for (const panel of document.querySelectorAll('main [class*="panel"]')) {
        panel.scrollTop = 0;
      }
    });
  // The open list under a + button, whose items are plain buttons
  const addList = (button) => button.locator("xpath=following-sibling::div[1]");
  // Where the + menu puts it: into the selected group or the selected
  // element's group, else on its own
  const addStudio = async (item) => {
    const add = page.getByRole("button", {
      name: tr("Add a group or an element"),
    });
    await add.click();
    await addList(add)
      .getByRole("button", { name: tr(item), exact: true })
      .click();
  };
  // The selected element's box, in px of the canvas
  const placeAt = async (x, y, width, height) => {
    const box = { X: x, Y: y, Width: width, Height: height };
    for (const [name, value] of Object.entries(box)) {
      await studioNumber(name).fill(String(value));
    }
  };
  // A color typed into one of the selected shape's swatches
  const paint = async (scope, color) => {
    await scope.getByRole("button", { name: tr("Choose color") }).click();
    await page.getByPlaceholder(tr("Type a color")).fill(color);
    await page.keyboard.press("Escape");
  };
  const bordered = async () => {
    await page
      .getByRole("checkbox", { name: tr("Border"), exact: true })
      .check();
  };
  const shapeTile = (name) =>
    studioGroup("Shape").getByRole("radio", { name: tr(name), exact: true });
  const studioText = studioGroup("Text", "studio.fields.text");
  const stage = page.locator('[class*="stage_frame"] > div[tabindex="0"]');
  const studioRow = (name) => elementList.getByRole("button", { name }).first();

  await addStudio("New group");
  await addStudio("Shape");
  await bordered();
  await paint(studioGroup("Border"), "#f43f5e");
  await page
    .getByRole("spinbutton", { name: tr("Border width"), exact: true })
    .fill("6");
  await placeAt(90, 160, 900, 220);
  await addStudio("Text");
  await studioText.getByRole("textbox").fill(say("{likes} likes"));
  await studioNumber("Size").fill("80");
  await placeAt(90, 210, 900, 120);
  await addStudio("Shape");
  await shapeTile("Star").check();
  await paint(studioGroup("Fill"), "#f43f5e");
  await placeAt(890, 60, 150, 150);

  await stage.press("Escape");
  await addStudio("New group");
  await addStudio("Shape");
  await shapeTile("Speech bubble").check();
  await bordered();
  await placeAt(260, 1140, 740, 300);
  await addStudio("Text");
  await studioText
    .getByRole("textbox")
    .fill(say("Thanks for the follow, {username}!"));
  await studioNumber("Size").fill("60");
  await placeAt(300, 1170, 660, 170);
  await page
    .getByRole("radio", { name: tr("Shows on an event"), exact: true })
    .check();
  await addStudio("Viewer's picture");
  await placeAt(60, 1400, 220, 220);

  await stage.press("Escape");
  await addStudio("Image or video");
  await page
    .getByRole("button", { name: tr("Pick a file"), exact: true })
    .click();
  await dialog.getByRole("button", { name: /tokio-logo/ }).click();
  await dialog.waitFor({ state: "detached" });
  await placeAt(390, 620, 300, 300);

  // The editor with the star selected, its Shape picker showing. Its
  // settings start at the top: placing the logo scrolled them to the box.
  await studioRow(tr("Star")).click();
  await panelsToTop();
  await page.waitForTimeout(500);
  await crop("studio-editor", page.getByRole("main"), { pad: 0 });
  await shoot("overlay-studio");
  // The panel the list fills
  await crop("studio-elements", elementList.locator(".."));
  // The follow's text, with the event's values under the LIVE numbers
  await studioRow(say("Thanks for the follow, {username}!")).click();
  await crop("studio-text", studioText);
  // The logo cropped on the canvas, zoomed in on it: all of it, the parts
  // cut away dimmed
  await studioRow("tokio-logo").click();
  await studioNumber("Left", "studio.fields.cropLeft").fill("18");
  await studioNumber("Right", "studio.fields.cropRight").fill("18");
  const zoomIn = page.getByRole("button", {
    name: tr("Zoom in (Ctrl++)"),
    exact: true,
  });
  await zoomIn.click();
  await zoomIn.click();
  await page
    .getByRole("button", {
      name: tr("Crop on the canvas (double-click)"),
      exact: true,
    })
    .click();
  // Around its frame, centered in the view, with the parts cut away
  await crop("studio-crop", page.locator("[data-cropping]"), { pad: 96 });
  await stage.press("Escape");
  await page
    .getByRole("button", { name: tr("Zoom to fit (Ctrl+0)"), exact: true })
    .click();
  // Nothing selected: the rulers, and a guide across each middle
  await stage.press("Escape");
  await page
    .getByRole("button", {
      name: tr("Rulers and guides (Ctrl+R)"),
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: tr("Add vertical"), exact: true })
    .click();
  await page
    .getByRole("button", { name: tr("Add horizontal"), exact: true })
    .click();
  await crop("studio-guides", page.locator('[class*="stage_frame"]'), {
    pad: 0,
  });
  // The rulers off again, for the canvas's next picture
  await page
    .getByRole("button", {
      name: tr("Rulers and guides (Ctrl+R)"),
      exact: true,
    })
    .click();

  // The follow message's When: in on a follow, with an entrance and an exit.
  // The settings' lists re-render as Playwright scrolls to an option, so
  // its click never settles: the option gets the click event itself.
  const choose = async (field, option, key) => {
    const select = page.getByRole("combobox", { name: tr(field), exact: true });
    const name = tr(option, key);
    if ((await select.innerText()).trim() === name) return;
    const item = page.getByRole("option", { name, exact: true });
    // A click while the last list closes can leave this one shut
    for (let tries = 0; tries < 3 && !(await item.isVisible()); tries++) {
      await select.click();
      await item.waitFor({ timeout: 3000 }).catch(() => {});
    }
    await item.dispatchEvent("click");
  };
  await studioRow(say("Thanks for the follow, {username}!")).click();
  await choose("Trigger", "Follow", "triggers.follow");
  await choose("Entrance", "Pop", "studio.entrances.pop");
  await choose("Exit", "Slide down", "studio.exits.slide-down");
  // Scrolled to the trigger, the block's middle, so the panel shows all of it
  await crop("studio-when", [
    studioGroup("Trigger"),
    studioGroup("When", "studio.when.title"),
    studioGroup("Seconds on screen"),
  ]);

  // A round camera, Chromium's test camera (drive.mjs --fake-camera), with
  // the canvas showing it. Its 16:9 cut to a square rounds to a circle.
  await stage.press("Escape");
  await addStudio("Camera");
  await placeAt(700, 560, 360, 360);
  await studioNumber("Left", "studio.fields.cropLeft").fill("22");
  await studioNumber("Right", "studio.fields.cropRight").fill("22");
  await page
    .getByRole("slider", {
      name: tr("Round corners (0%)", "studio.fields.rounding", {
        rounding: "0",
      }),
    })
    .fill("50");
  await panelsToTop();
  await crop(
    "studio-camera",
    [page.locator('[class*="stage_frame"]'), studioGroup("Quality")],
    {
      pad: 16,
      ready: () =>
        page.waitForFunction(() =>
          [...document.querySelectorAll("main video")].some(
            (video) => video.readyState >= 2 && video.videoWidth > 0,
          ),
        ),
    },
  );

  // Test overlays
  await tool(tr("Test overlays"));
  await page
    .getByRole("textbox", { name: tr("Overlay name"), exact: true })
    .fill(say("My overlay"));
  await page.getByTitle(tr("Create ID")).click();
  await crop("tools-test-overlays", toolSection(tr("Test overlays")));

  // LIVE history on All time, once its own request found no LIVEs
  await tool(tr("LIVE history"));
  await page
    // Its text runs around a link, so it's matched without the tags
    .getByText(
      tr(en["coinStats.list.empty"], "coinStats.list.empty").replace(
        /<\/?link>/g,
        "",
      ),
    )
    .waitFor();
  await push("app:lives:res:get", { data: { lives: LIVES, gifters: GIFTERS } });
  await page
    .getByRole("listbox", { name: tr("Your LIVEs") })
    .getByRole("option")
    .nth(1)
    .waitFor();
  await crop("coin-stats", toolSection(tr("LIVE history")));

  // Fans, once its own request found none, with TikTok's badges loaded
  await tool(tr("Fans"));
  await page.getByText(tr(en["fans.empty"], "fans.empty")).waitFor();
  await push("app:tools:res:fans:get", { data: FANS });
  await page.waitForFunction(() => {
    const badges = [...document.querySelectorAll("main ul img")];
    return badges.length > 0 && badges.every((img) => img.complete);
  });
  await crop("fans", toolSection(tr("Fans")));

  // Settings, with a made-up network address in place of main's, for the
  // overlay server and the remote control's link and QR code
  await open(tr("Settings"), tr("Profiles"));
  await section(tr("Overlay server"))
    .getByText(/^\d+\.\d+\.\d+\.\d+$/)
    .first()
    .waitFor();
  await push("app:settings:res:network", { addresses: ["192.168.1.20"] });
  await section(tr("Overlay server"))
    .getByText("192.168.1.20", { exact: true })
    .waitFor();
  await crop("settings-tiktok-live", section("TikTok LIVE"), { width: 640 });
  await crop("settings-overlay-server", section(tr("Overlay server")), {
    width: 640,
  });
  // Chat translation off, as it starts. Down to Updates: with Tray too, the
  // sections are taller than the window.
  await crop("settings", [section("TikTok LIVE"), section(tr("Updates"))], {
    width: 640,
  });
  await crop("settings-profiles", section(tr("Profiles")));

  // Chat translation, tested with a message in another language. Google's
  // answer is pushed after main's, so the shot doesn't depend on it.
  const translated = TRANSLATED[base];
  const translation = section(tr("Chat translation"));
  // Through IPC, which main answers with the settings: the list would close
  // as the page scrolls to its search box
  await page.evaluate(
    (language) =>
      Reflect.get(globalThis, "api").emit("app:settings:set:translation", {
        language,
      }),
    translated.to,
  );
  await translation
    .getByPlaceholder(tr("Type a message in another language..."))
    .fill(translated.text);
  const test = translation.getByRole("button", {
    name: tr("Test", "common.test"),
    exact: true,
  });
  await test.click();
  // Main's own answer, or its failure, ends the loading
  await page.waitForFunction(
    (button) => !button.querySelector('[role="status"]'),
    await test.elementHandle(),
  );
  await push("app:settings:res:test:translation", {
    success: true,
    // The window numbers its tests from 1
    id: "translation-test:1",
    data: {
      kind: "translated",
      translation: {
        text: translated.translation,
        from: translated.from,
        to: translated.to,
      },
    },
  });
  await translation.getByText(translated.translation).waitFor();
  // The new Settings shots show a section's controls alone, at the docs'
  // column width
  await crop("settings-translation", body(tr("Chat translation")));

  // Shortcuts: F13 to F16, which a macro pad sends and no keyboard has, so
  // the run takes no keys from other apps
  const shortcuts = section(tr("Shortcuts"));
  for (const [action, key] of [
    ["skipSong", "F13"],
    ["stopTts", "F14"],
    ["replayAlert", "F15"],
    ["pause", "F16"],
  ]) {
    const name = `settings.shortcuts.${action}`;
    const field = shortcuts
      .getByRole("group", { name: tr(en[name], name) })
      .getByRole("button")
      .first();
    await field.click();
    await field.dispatchEvent("keydown", { key, code: key, bubbles: true });
    await shortcuts.getByText(key, { exact: true }).waitFor();
  }
  await crop("settings-shortcuts", body(tr("Shortcuts")));

  // Remote control, on, with its QR code: its link holds the address above
  const remote = section(tr("Remote control"));
  const remoteOn = remote.getByRole("checkbox", {
    name: tr("Enable remote control"),
  });
  await remoteOn.check();
  await remote
    .getByRole("button", { name: tr("Show QR code and key") })
    .click();
  const qr = remote.getByRole("img", {
    name: tr("QR code of the remote control link"),
  });
  await qr.waitFor();
  // From the switch to the code and its fields
  await crop("settings-remote", [remoteOn, qr.locator("..")]);
  // AI assistants, the next section, at Claude Code, the first. Its setup
  // shows with the key.
  const assistants = section(tr("AI assistants"));
  await assistants
    .getByRole("button", { name: tr("Show setup and key") })
    .click();
  await crop(
    "settings-mcp",
    assistants
      .getByRole("group", { name: tr("AI assistant"), exact: true })
      .locator(".."),
  );

  // Voice engines, with the + menu of the engines it can add. At the top of
  // the window, so the menu opens down over its own section.
  const voiceKeys = section(tr("Voice engines"));
  await voiceKeys.evaluate((el) => el.scrollIntoView({ block: "start" }));
  const addEngine = voiceKeys.getByRole("button", {
    name: tr("Add a voice engine"),
  });
  await addEngine.click();
  const engineMenu = addList(addEngine);
  // The other sections hidden: the menu reaches over the next one
  const others = (visibility) =>
    voiceKeys.evaluate((own, value) => {
      for (const el of document.querySelectorAll("main section")) {
        if (el !== own) el.style.visibility = value;
      }
    }, visibility);
  await others("hidden");
  await crop("settings-voice-engines", [voiceKeys, engineMenu], {
    width: 640,
  });
  await others("");
  await page.keyboard.press("Escape");

  // The phone remote, as a phone's browser shows it. Nothing is live here,
  // so its state is made up: a LIVE, a song and an alert to replay.
  if (web) {
    const { key } = JSON.parse(
      readFileSync(join(home, ".tokio", "settings", "tokio.json"), "utf8"),
    ).settings.remote;
    // Grayscale text, as drive.mjs gives the app
    const browser = await chromium.launch({
      channel: "msedge",
      args: ["--disable-lcd-text"],
    });
    // A 390×844 phone's browser, under its address and tool bars
    const phone = await browser.newPage({
      viewport: { width: 390, height: 664 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    await phone.route("**/remote/api/state", (route) =>
      route.fulfill({
        json: {
          paused: false,
          live: "tokio.demo",
          music: true,
          song: {
            title: "Blinding Lights - The Weeknd",
            thumbnail: "https://cover.example/blinding-lights.svg",
          },
          canReplay: true,
        },
      }),
    );
    await phone.route("https://cover.example/**", (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: COVER }),
    );
    await phone.goto(
      `http://127.0.0.1:37891/remote/#key=${encodeURIComponent(key)}`,
    );
    await phone.getByText("@tokio.demo").waitFor();
    await phone.waitForFunction(() =>
      [...document.images].every((img) => img.complete),
    );
    await phone.waitForTimeout(500);
    await phone.screenshot({ path: join(docs, "remote.png") });
    await browser.close();
  }

  // Format, now with Read translations to check
  await open(tr("TTS"), tr("Voice"));
  await crop("tts-format", body(tr("Format")));
  // An overlay of your own, the e2e fixture under the docs' example name
  const own = join(home, "likes-counter");
  cpSync(join(repo, "test", "fixtures", "overlay"), own, { recursive: true });
  writeFileSync(
    join(own, "info.yaml"),
    "name: Likes Counter\nversion: 1.0.0\nconfig: false\n",
  );
  await pick(own);
  // After the gallery's shots, so it stays out of them
  await open(tr("Overlays"), tr("Overlays"));
  await page.getByTitle(tr("Import overlay"), { exact: true }).click();
  await page
    .getByRole("heading", { name: "Likes Counter", exact: true })
    .waitFor();
  // The gallery's header, with the + that imports
  await crop("overlays-import", [
    page.getByRole("heading", { name: tr("Overlays"), exact: true }),
    page.getByText(tr("Browser sources for your streaming app."), {
      exact: true,
    }),
    page.getByTitle(tr("Import overlay"), { exact: true }),
  ]);

  // The Library, with the files the alerts above added
  await open(tr("Alerts"), tr("Alerts"));
  await page.getByRole("button", { name: tr("Library"), exact: true }).click();
  await page
    .getByRole("heading", { name: tr("Library"), exact: true })
    .waitFor();
  // From the title to the list's end: the section fills the window
  await crop("alerts-library", [
    page.getByRole("heading", { name: tr("Library"), exact: true }),
    page.getByRole("list", { name: tr("Sounds"), exact: true }),
  ]);

  await open(tr("Settings"), tr("Profiles"));
  await page.getByTitle(tr("Create a profile")).click();
  await page
    .getByPlaceholder(tr("e.g. Chill Stream"))
    .fill(say("Just Chatting"));
  await page.getByRole("button", { name: tr("Create profile") }).click();
  await dialog.waitFor({ state: "detached" });

  // The title bar's menus, each with its button and little else. Closing
  // a toast is a click outside, which closes a menu, so they go first. The
  // profiles can't be switched while connected, so before the LIVE.
  const menu = titleBar.locator('[class*="menu"]');
  // The page under a menu, hidden so nothing shows around it. By tag, as a
  // hidden element has no role.
  const behind = (visibility) =>
    page
      .locator("main")
      .evaluate((el, value) => (el.style.visibility = value), visibility);
  await settle();
  const profiles = titleBar
    .getByRole("button", {
      name: tr("Profile: Default", "components.profileDropdown.label", {
        name: "Default",
      }),
    })
    .first();
  await profiles.click();
  await behind("hidden");
  await crop("profiles-menu", [profiles, menu], { pad: 8, top: 0 });
  await behind("");
  await profiles.click();

  // Home, LIVE, last: what main would push while connected
  await open(tr("Home", "nav.home"), tr("Dashboard"));
  await toggle(page.getByRole("checkbox", { name: tr("TTS"), exact: true }));
  await crop("home-features", section(tr("Active features")));
  await page.getByTitle(tr("Feed settings")).click();
  await crop("home-feed-settings", dialog);
  await dialog.getByRole("button", { name: tr("Cancel") }).click();
  await page.getByPlaceholder(tr("@username")).fill("@tokio.demo");
  // The box alone: the platform's tab with its +, and its connection
  await crop("home-connect", page.locator('[data-tour="connect"]'), {
    pad: 16,
  });
  // A downloaded update, then a state that shows no button
  await push("app:updates:res:status", { state: "ready", version: "1.5.0" });
  await crop("update-button", titleBar, { left: 600, top: 0 });
  await push("app:updates:res:status", { state: "unsupported" });
  const gifts = JSON.parse(
    readFileSync(join(home, ".tokio", "extra", "gifts.json"), "utf8"),
  );
  const gift = (label, count) => {
    const { img, coins } = gifts.find((g) => g.label === label);
    return { name: label, image: img, count, coins: coins * count };
  };
  const activity = [
    {
      type: "chat",
      user: user("Maya", "maya.draws"),
      text: say("this song is a vibe 🎶"),
      emotes: [],
    },
    { type: "gift", user: user("Leo", "leo_on_air"), gift: gift("Galaxy", 1) },
    { type: "follow", user: user("Sunny Fox", "sunnyfox") },
    {
      type: "chat",
      user: user("Pixel Panda", "pixel.panda"),
      text: "!play Blinding Lights",
      emotes: [],
    },
    { type: "gift", user: user("Ana", "ana.bakes"), gift: gift("Rose", 5) },
    {
      type: "join",
      users: [
        user("Kai", "kai.k"),
        user("Noor", "noor22"),
        user("Theo", "theo.plays"),
      ],
      count: 7,
    },
    { type: "share", user: user("Jules", "jules.mp4") },
    {
      type: "chat",
      user: user("Ravi", "ravi.codes"),
      text: say("hi from Lisbon 👋"),
      emotes: [],
    },
    { type: "superfan", user: user("Emma", "emma.m") },
    {
      type: "gift",
      user: user("Sam", "samwise"),
      gift: gift("Finger Heart", 3),
    },
  ].map((item, id) => ({ ...item, id: 100 - id }));
  // live: without it, Home shows a connect still in progress
  await push("app:home:res:connect", {
    success: true,
    live: true,
    platforms: { tiktok: "connected" },
    stats: {
      views: 18250,
      viewers: 342,
      likes: 52410,
      platformViewers: { tiktok: 342 },
    },
  });
  const totals = {
    followers: 48,
    shares: 17,
    gifts: 126,
    coins: 3480,
    kicks: 0,
    bits: 0,
    superChats: 0,
    giftSubs: 0,
  };
  // Each minute's highest viewer count: a climb, a peak of 412, then
  // settling toward the 342 watching now
  const viewers = [
    40, 82, 94, 109, 145, 165, 161, 176, 209, 220, 220, 247, 276, 276, 275, 297,
    308, 295, 299, 325, 332, 325, 342, 365, 359, 349, 364, 373, 357, 355, 378,
    385, 374, 385, 405, 397, 382, 392, 401, 386, 381, 402, 401, 397, 402, 404,
    409, 412, 397, 403, 388, 378, 394, 398, 378, 373, 384, 370, 344, 344, 353,
    339, 330, 351, 365, 354, 356, 374, 372, 354, 360, 378, 371, 363, 381, 371,
    366, 368, 361, 355, 350, 346, 342,
  ];
  await push("app:home:res:session", {
    data: {
      startedAt: Date.now() - (1 * 60 + 23) * 60_000,
      totals,
      activity,
      viewers,
      platforms: { tiktok: { totals, viewers } },
      usd: 0,
    },
  });
  // This LIVE's top gifters, from the feed's people
  const gifters = [
    ["Leo", "leo_on_air", 1000, 1],
    ["Ana", "ana.bakes", 480, 14],
    ["Sam", "samwise", 300, 9],
  ].map(([username, handle, coins, gifts], i) => ({
    userId: `live-gifter-${i}`,
    username,
    handle,
    picture: "",
    coins,
    gifts,
    giftSubs: 0,
    giftedAt: Date.now() - (i + 1) * 60_000,
  }));
  await push("app:home:res:gifters", { byPlatform: { tiktok: gifters } });
  // A song playing, so the rail shows it at its foot
  await push("app:music:res:music:connected", { success: true });
  await push("app:home:res:songs", {
    data: [
      {
        title: "Blinding Lights - The Weeknd",
        thumbnail: "",
        playing: true,
        played: false,
      },
    ],
  });
  await shoot("dashboard");
  await crop("dashboard", page.locator("body"), { pad: 0 });

  await settle();
  const bell = titleBar.getByTitle(tr("Notifications"));
  await bell.click();
  await behind("hidden");
  await crop("notifications", [bell, menu], { pad: 8, top: 0 });
  await behind("");
  await bell.click();

  // Paused, as a shortcut or the phone would: Home says so at its top
  await page.evaluate(() =>
    Reflect.get(globalThis, "api").emit("app:controls:run", {
      action: "pause",
      paused: true,
    }),
  );
  await crop("home-paused", section(tr("Tokio is paused")));
};
