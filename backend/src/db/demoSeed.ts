import crypto from "node:crypto";
import { markBoardInitialized } from "./board.js";
import type { BlomboardDB } from "./connection.js";

/**
 * Populates an ephemeral in-memory database with a curated showcase layout,
 * sample bookmarks, categories, notes/todos, and interactive widgets for DEMO_MODE=true.
 */
export function seedDemoData(db: BlomboardDB): void {
  const sqlite = db.sqlite;
  const now = Date.now();

  db.updateGeneralSettings({
    siteTitle: "Blomboard (Demo)",
    secureMode: false,
    activeThemeId: "autumn",
    borderRadius: 4,
    gridColumns: 12,
    subgridPositioning: false,
    layoutPreset: "blom-suite",
  });

  // Categories
  const categories = [
    { id: "demo-cat-dev", name: "Development", sortOrder: 0 },
    { id: "demo-cat-selfhosted", name: "Self-Hosted", sortOrder: 1 },
    { id: "demo-cat-reading", name: "Reading", sortOrder: 2 },
  ];
  const insertCat = sqlite.prepare(
    "INSERT OR IGNORE INTO categories (id, name, sort_order, is_hidden) VALUES (?, ?, ?, 0)",
  );
  for (const cat of categories) {
    insertCat.run(cat.id, cat.name, cat.sortOrder);
  }

  // Bookmarks
  const bookmarks = [
    {
      id: "demo-bm-github",
      name: "GitHub",
      url: "https://github.com",
      fav: 1,
      cats: ["demo-cat-dev"],
    },
    {
      id: "demo-bm-mdn",
      name: "MDN Web Docs",
      url: "https://developer.mozilla.org",
      fav: 1,
      cats: ["demo-cat-dev"],
    },
    {
      id: "demo-bm-solid",
      name: "SolidJS",
      url: "https://www.solidjs.com",
      fav: 0,
      cats: ["demo-cat-dev"],
    },
    {
      id: "demo-bm-hono",
      name: "Hono",
      url: "https://hono.dev",
      fav: 0,
      cats: ["demo-cat-dev"],
    },
    {
      id: "demo-bm-selfhst",
      name: "selfh.st",
      url: "https://selfh.st",
      fav: 1,
      cats: ["demo-cat-selfhosted"],
    },
    {
      id: "demo-bm-openmeteo",
      name: "Open-Meteo",
      url: "https://open-meteo.com",
      fav: 0,
      cats: ["demo-cat-selfhosted"],
    },
    {
      id: "demo-bm-hn",
      name: "Hacker News",
      url: "https://news.ycombinator.com",
      fav: 1,
      cats: ["demo-cat-reading"],
    },
    {
      id: "demo-bm-lobsters",
      name: "Lobsters",
      url: "https://lobste.rs",
      fav: 0,
      cats: ["demo-cat-reading"],
    },
  ];

  const insertBm = sqlite.prepare(`
    INSERT OR IGNORE INTO bookmarks (id, name, url, icon_path, is_favorite, sort_order, created_at)
    VALUES (?, ?, ?, NULL, ?, ?, ?)
  `);
  const insertBmCat = sqlite.prepare(
    "INSERT OR IGNORE INTO bookmark_categories (bookmark_id, category_id) VALUES (?, ?)",
  );

  bookmarks.forEach((bm, idx) => {
    insertBm.run(bm.id, bm.name, bm.url, bm.fav, idx, now);
    for (const catId of bm.cats) {
      insertBmCat.run(bm.id, catId);
    }
  });

  // Placed widgets
  const notesInstanceId = "demo-inst-notes";
  const instances = [
    {
      id: "demo-inst-clock",
      widgetId: "core.clock",
      titleOverride: null,
      x: 0,
      y: 0,
      w: 12,
      h: 2,
      mobileOrder: 0,
      frameless: 1,
      config: { showGreeting: true, showDate: true, showSeconds: false, format24h: true },
    },
    {
      id: "demo-inst-omnibox",
      widgetId: "core.omnibox",
      titleOverride: null,
      x: 2,
      y: 2,
      w: 8,
      h: 2,
      mobileOrder: 1,
      frameless: 1,
      config: {
        placeholder: "Search, try !gh solidjs, 24*60, 10 km to mi, or 50 EUR in USD...",
        showBangHints: true,
        openInNewTab: false,
      },
    },
    {
      id: "demo-inst-bookmarks",
      widgetId: "core.bookmarks",
      titleOverride: null,
      x: 0,
      y: 4,
      w: 7,
      h: 5,
      mobileOrder: 2,
      frameless: 0,
      config: { viewMode: "row", rowHeight: 36, showFavicons: true },
    },
    {
      id: notesInstanceId,
      widgetId: "util.notes",
      titleOverride: "Welcome & Notes",
      x: 7,
      y: 4,
      w: 5,
      h: 5,
      mobileOrder: 3,
      frameless: 0,
      config: { defaultTab: "notes" },
    },
    {
      id: "demo-inst-pomodoro",
      widgetId: "util.pomodoro",
      titleOverride: null,
      x: 0,
      y: 9,
      w: 4,
      h: 3,
      mobileOrder: 4,
      frameless: 0,
      config: { activePreset: "classic", soundEnabled: true, soundVolume: 60 },
    },
    {
      id: "demo-inst-weather",
      widgetId: "util.weather",
      titleOverride: null,
      x: 4,
      y: 9,
      w: 4,
      h: 3,
      mobileOrder: 5,
      frameless: 0,
      config: { location: "Stockholm", units: "celsius", showForecast: true },
    },
    {
      id: "demo-inst-hn",
      widgetId: "util.hn-pulse",
      titleOverride: null,
      x: 8,
      y: 9,
      w: 4,
      h: 3,
      mobileOrder: 6,
      frameless: 0,
      config: {},
    },
  ];

  const insertInst = sqlite.prepare(`
    INSERT OR IGNORE INTO widget_instances (
      id, widget_id, title_override, x, y, w, h,
      mobile_order, frameless, admin_only, config_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  for (const inst of instances) {
    insertInst.run(
      inst.id,
      inst.widgetId,
      inst.titleOverride,
      inst.x,
      inst.y,
      inst.w,
      inst.h,
      inst.mobileOrder,
      inst.frameless,
      JSON.stringify(inst.config),
    );
  }

  // Sample note & todos
  const demoTodos = [
    { id: crypto.randomUUID(), text: "Try typing 42 * 18 or 100 EUR in USD in the omnibox", done: false },
    { id: crypto.randomUUID(), text: "Use !gh, !w, or !ddg bang shortcuts", done: false },
    { id: crypto.randomUUID(), text: "Start a Pomodoro focus session below", done: false },
    { id: crypto.randomUUID(), text: "Read [SolidJS docs](https://www.solidjs.com)", done: true },
  ];

  const demoMarkdown = [
    "### Welcome to Blomboard (Demo Mode)",
    "",
    "This instance is running in read-only **Demo Mode** backed by an ephemeral in-memory SQLite database.",
    "",
    "- Try math (`(12 + 8) * 3`), unit conversions (`100 km to mi`), and `!bang` search in the Omnibox.",
    "- Press `/` anywhere to jump to the search bar.",
    "- Deploy your own instance with Docker or `./run.sh` to unlock layout editing, themes, backups, and custom widgets.",
  ].join("\n");

  sqlite
    .prepare(`
      INSERT OR IGNORE INTO notes (id, instance_id, title, content, todos_json, sketches_json, updated_at)
      VALUES (?, ?, ?, ?, ?, '[]', ?)
    `)
    .run(
      "demo-note-1",
      notesInstanceId,
      "Welcome",
      demoMarkdown,
      JSON.stringify(demoTodos),
      now,
    );

  markBoardInitialized(sqlite);
  db.setOnboarded(true);
}
