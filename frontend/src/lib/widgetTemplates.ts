export interface CodeEditorStarterTemplate {
  id: string;
  label: string;
  description: string;
  manifestJson: string;
  entryCode: string;
  styleCss: string;
}

export const CODE_EDITOR_TEMPLATES: CodeEditorStarterTemplate[] = [
  {
    id: "stat-card",
    label: "Stat Card",
    description: "Themed metric tiles using sdk.ui.StatGrid & StatCard.",
    manifestJson: JSON.stringify(
      {
        id: "custom.stats-example",
        name: "Custom Metrics",
        version: "1.0.0",
        author: "local",
        description: "Displays custom metric cards with shared Blomboard UI primitives.",
        category: "custom",
        renderer: "module",
        entry: "index.js",
        styles: "style.css",
        defaultSize: { w: 4, h: 2, minW: 2, minH: 2 },
        supportsFrameless: true,
        configSchema: {
          heading: { type: "string", label: "Subtitle", default: "Live summary" },
        },
        proxyRules: [],
      },
      null,
      2,
    ),
    entryCode: `export function mount(container, sdk) {
  const cfg = sdk.config();
  const grid = sdk.ui.StatGrid({
    columns: 2,
    items: [
      { label: "Status", value: "Online", tone: "success" },
      { label: "Theme", value: sdk.theme().mode, tone: "primary" },
    ],
  });

  console.log("Mounted custom stats widget", { theme: sdk.theme().id });

  container.replaceChildren(
    sdk.ui.WidgetShell({
      title: sdk.title(),
      subtitle: typeof cfg.heading === "string" ? cfg.heading : "",
      frameless: sdk.frameless(),
      content: grid,
    }),
  );
}
`,
    styleCss: `/* Scoped automatically to this widget instance */
.bb-ui-stat-card {
  transition: transform 120ms ease;
}
.bb-ui-stat-card:hover {
  transform: translateY(-1px);
}
`,
  },
  {
    id: "item-list",
    label: "Interactive List (KV)",
    description: "Compact list with persisted per-instance counter using sdk.store.",
    manifestJson: JSON.stringify(
      {
        id: "custom.counter-list",
        name: "Quick Counter",
        version: "1.0.0",
        author: "local",
        description: "Demonstrates sdk.store KV persistence and shared UI primitives.",
        category: "custom",
        renderer: "module",
        entry: "index.js",
        styles: "style.css",
        defaultSize: { w: 4, h: 3, minW: 2, minH: 2 },
        supportsFrameless: true,
        configSchema: {
          label: { type: "string", label: "Counter label", default: "Daily check-ins" },
        },
        proxyRules: [],
      },
      null,
      2,
    ),
    entryCode: `export async function mount(container, sdk) {
  let count = 0;
  try {
    const saved = await sdk.store.get("count");
    if (typeof saved === "number") count = saved;
  } catch (err) {
    console.warn("Could not load saved count:", err);
  }

  function render() {
    const cfg = sdk.config();
    const wrap = document.createElement("div");
    wrap.className = "custom-counter-wrap";

    wrap.appendChild(
      sdk.ui.StatCard({
        label: typeof cfg.label === "string" && cfg.label ? cfg.label : "Count",
        value: String(count),
        tone: "primary",
      }),
    );

    const actions = sdk.ui.ActionRow({
      actions: [
        {
          label: "+1",
          variant: "primary",
          onClick: async () => {
            count += 1;
            render();
            if (sdk.isAdmin()) await sdk.store.set("count", count);
          },
        },
        {
          label: "Reset",
          variant: "ghost",
          onClick: async () => {
            count = 0;
            render();
            if (sdk.isAdmin()) await sdk.store.set("count", 0);
          },
        },
      ],
    });
    wrap.appendChild(actions);

    container.replaceChildren(
      sdk.ui.WidgetShell({
        title: sdk.title(),
        frameless: sdk.frameless(),
        content: wrap,
      }),
    );
  }

  render();
}
`,
    styleCss: `.custom-counter-wrap {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
`,
  },
  {
    id: "media-grid",
    label: "Media Grid",
    description: "Responsive thumbnail gallery using sdk.ui.MediaGrid.",
    manifestJson: JSON.stringify(
      {
        id: "custom.media-gallery",
        name: "Custom Gallery",
        version: "1.0.0",
        author: "local",
        description: "Sample responsive media grid widget.",
        category: "custom",
        renderer: "module",
        entry: "index.js",
        styles: "style.css",
        defaultSize: { w: 6, h: 4, minW: 3, minH: 2 },
        supportsFrameless: true,
        configSchema: {},
        proxyRules: [],
      },
      null,
      2,
    ),
    entryCode: `export function mount(container, sdk) {
  const placeholder = (label, bg) =>
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" fill="' +
        bg +
        '"/><text x="80" y="64" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="14">' +
        label +
        "</text></svg>",
    );

  const grid = sdk.ui.MediaGrid({
    minItemWidthPx: 96,
    items: [
      { src: placeholder("Tile 1", "#3b82f6"), alt: "Tile 1", caption: "First item", badge: "NEW" },
      { src: placeholder("Tile 2", "#10b981"), alt: "Tile 2", caption: "Second item" },
      { src: placeholder("Tile 3", "#f59e0b"), alt: "Tile 3", caption: "Third item" },
      { src: placeholder("Tile 4", "#8b5cf6"), alt: "Tile 4", caption: "Fourth item" },
    ],
  });

  container.replaceChildren(
    sdk.ui.WidgetShell({
      title: sdk.title(),
      frameless: sdk.frameless(),
      content: grid,
    }),
  );
}
`,
    styleCss: "",
  },
  {
    id: "blank",
    label: "Blank",
    description: "Minimal starting point with WidgetShell.",
    manifestJson: JSON.stringify(
      {
        id: "custom.my-widget",
        name: "My Custom Widget",
        version: "1.0.0",
        author: "local",
        description: "A custom Blomboard widget.",
        category: "custom",
        renderer: "module",
        entry: "index.js",
        styles: "style.css",
        defaultSize: { w: 4, h: 3, minW: 2, minH: 2 },
        supportsFrameless: true,
        configSchema: {},
        proxyRules: [],
      },
      null,
      2,
    ),
    entryCode: `export function mount(container, sdk) {
  const el = document.createElement("div");
  el.className = "my-widget-root";
  el.textContent = "Hello from " + sdk.title() + "!";

  container.replaceChildren(
    sdk.ui.WidgetShell({
      title: sdk.title(),
      frameless: sdk.frameless(),
      content: el,
    }),
  );

  return () => {
    // Optional cleanup on unmount or hot-reload
  };
}
`,
    styleCss: `.my-widget-root {
  font-size: 13px;
  color: var(--text);
}
`,
  },
];
