# Blomboard

A fast, self-hosted browser startpage and modular Bento Grid widget dashboard built for the `blom-` self-hosted suite. Start with a clean, frameless startpage (Clock, Omnibox, Bookmarks) and expand into a full custom dashboard with built-in utilities, encrypted API proxies, and custom widgets.

## Features

- **Configurable Bento Grid**: 6 to 24 desktop columns, optional `0.5`-cell subgrid positioning, drag-and-drop move and resize, collision push-down, undo/redo history, desktop/mobile preview & ordering, frameless chrome toggle, admin-only widget visibility, and saved custom layout presets.
- **Core Startpage Widgets**:
  - **Clock & Greeting**: Dynamic sizing, timezone override, 12h/24h toggle, and time-of-day greetings.
  - **Omnibox**: Multi-engine search, `!bang` shortcuts, configurable search autocomplete (DuckDuckGo, Google, Wikipedia, Brave, or custom JSON endpoint), bookmark suggestions, direct URL/IP navigation, safe math evaluator, offline unit converter, and provider-agnostic currency converter (Frankfurter default + custom endpoint).
  - **Bookmarks Grid**: Multi-category bookmarks, favorites filter, Row & Icon display modes, manual drag-and-drop or alphabetical sorting, auto-fetched locally cached favicons, custom icon upload (PNG/JPG/WebP/GIF/ICO/sanitized SVG), and Netscape HTML bookmark import/export.
- **Built-in `blom-` Suite & Utility Widgets**:
  - **Blombooru**: Media Feed (search query, recent/random order, rating filter, optional blur, proxied thumbnails) and Library Stats with quick search.
  - **Blombook & Blombrain**: Quick-launch placeholders ready for future API integration.
  - **Utilities**: Service Health Monitor (HTTP/TCP), Quick Notes / Todos / SVG Sketches (with link support and tab pinning), Weather (keyless Open-Meteo), RSS & Atom Reader, Pomodoro Focus & Tracker (with volume slider and custom audio upload), GitHub Repo & Release Radar, Hacker News Top Stories (zero-JS declarative), and Homelab API & Webhook Runner.
- **Custom Widget Platform (4 Authoring & Install Flows)**:
  1. **`.zip` Package Upload**: Manifest validation, zip-slip and zip-bomb guards, multi-file ES module support, and live hot-reload.
  2. **GitHub / Manifest URL Installer**: Interactive Permission & Proxy Domain Review before installing.
  3. **No-Code Custom API Builder**: Zero-JavaScript declarative widgets with JSONPath extraction and live endpoint testing.
  4. **In-Browser Code Editor**: `widget.json`, `index.js`, and `style.css` tabs, starter templates, live preview sandbox with console/error capture, fork, hot-reload, and `.zip` export.
- **Theming, Appearance & Shortcuts**:
  - 10 built-in dark and light themes (Autumn, Dracula, Catppuccin Mocha/Latte, Everforest Dark/Light, Gruvbox Dark/Light, Nord Polar Night/Snow Storm) plus a live in-UI Theme Editor with JSON import/export.
  - Global configurable border radius (`0px` to `24px`), dynamic SVG dashboard favicon matching your theme, custom image/URL wallpapers with blur and dimming, Custom CSS injection, and rebindable keyboard shortcuts.
- **Security & Operations**:
  - Single-user Admin Mode (default public view + protected writes and private widgets) or optional Secure Mode (full login lock).
  - AES-256-GCM encryption at rest for API keys and secrets, SSRF guard for proxy rules, magic-byte validation for uploads, and automatic orphan file cleanup.
  - Live WAL-safe SQLite `.zip` Backup (`VACUUM INTO` + uploads + custom widgets) and atomic Restore in Settings.

## Requirements

- **Docker**: Docker + Docker Compose, or
- **Bare Metal**: Node.js `>= 24.0.0` (uses built-in `node:sqlite`, `node:crypto`, and `node:zlib` with zero native compilation).

## Quick Start

### Option 1: Docker Compose with GHCR Image (Recommended)

Pre-built multi-architecture images (`linux/amd64` and `linux/arm64`) are published automatically to GitHub Container Registry at `ghcr.io/mrblomblo/blomboard:latest`.

Create a `docker-compose.yml` file (or copy the one from this repository):

```yaml
services:
  blomboard:
    image: ghcr.io/mrblomblo/blomboard:latest
    container_name: blomboard
    restart: unless-stopped
    ports:
      - "7850:7850"
    environment:
      HOST: "0.0.0.0"
      PORT: "7850"
      DATA_DIR: "/app/data"
      COOKIE_SECURE: "false"
    volumes:
      - ./data:/app/data
```

Start Blomboard:

```bash
docker compose up -d
```

Open `http://localhost:7850` to complete first-run onboarding. All persistent state (SQLite database, uploads, custom widgets, and auto-generated secret key) is stored in `./data`.

To update to the latest release:

```bash
docker compose pull && docker compose up -d
```

Or run directly with `docker run`:

```bash
docker run -d \
  --name blomboard \
  --restart unless-stopped \
  -p 7850:7850 \
  -v "$(pwd)/data:/app/data" \
  ghcr.io/mrblomblo/blomboard:latest
```

### Option 2: Build Docker Image from Source

```bash
git clone https://github.com/mrblomblo/blomboard.git
cd blomboard
cp example.env .env
# Uncomment "build: ." in docker-compose.yml, then run:
docker compose up -d --build
```

### Option 3: Bare Metal (`./run.sh`)

```bash
git clone https://github.com/mrblomblo/blomboard.git
cd blomboard
./run.sh
```

`./run.sh` verifies Node.js 24+, creates `.env` from `example.env` on first run, installs dependencies, builds all workspaces, and starts Blomboard on `http://127.0.0.1:7850`. Pass `./run.sh --rebuild` after pulling updates.

### Auto-Start on Login (systemd user service)

```bash
mkdir -p ~/.config/systemd/user
cp scripts/blomboard.service.example ~/.config/systemd/user/blomboard.service
# Update WorkingDirectory, EnvironmentFile, and ExecStart paths in ~/.config/systemd/user/blomboard.service
systemctl --user daemon-reload
systemctl --user enable --now blomboard.service
```

## Configuration

Copy `example.env` to `.env` to customize server behavior:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker or to expose on LAN). |
| `PORT` | `7850` | HTTP listen port. |
| `DATA_DIR` | `./data` | Persistent directory for `blomboard.db`, `uploads/`, `widgets/`, and `.secret_key`. |
| `BLOMBOARD_SECRET_KEY` | *(auto-generated)* | Optional 32-byte hex key for AES-256-GCM secret encryption. Auto-generated into `DATA_DIR/.secret_key` if omitted. |
| `COOKIE_SECURE` | `false` | Set `true` when serving behind HTTPS (Caddy, Nginx, Traefik). |
| `DEMO_MODE` | `false` | Boots with curated ephemeral in-memory demo data and disables all mutations. |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed CORS origins for local Vite development. |

## Demo Mode

To preview Blomboard with sample bookmarks, notes, and interactive widgets without writing to disk:

```bash
DEMO_MODE=true npm start
```

Or directly from GHCR with Docker:

```bash
docker run --rm -p 7850:7850 -e DEMO_MODE=true ghcr.io/mrblomblo/blomboard:latest
```

All write endpoints, uploads, and login/onboarding mutations return `403` while Demo Mode is active.

## Account Recovery

If you forget your admin username or password, reset it from the CLI:

**Bare metal:**

```bash
npm run auth:reset -- --reset-password --invalidate-sessions
```

**Docker:**

```bash
docker compose exec blomboard npm run auth:reset -- --reset-password --invalidate-sessions
```

Pass `--username <name>` or `--password <pass>` for non-interactive resets.

## Backup & Restore

In **Settings -> System & Account**:

- **Download backup (.zip)** runs SQLite `VACUUM INTO` for a consistent live WAL snapshot and bundles `blomboard.db`, `uploads/`, and `widgets/`.
- **Restore** validates the archive, SQLite integrity (`PRAGMA quick_check`), required tables, and schema version before replacing `uploads/`, `widgets/`, and swapping the live database atomically.

## Default Keyboard Shortcuts

All shortcuts can be customized or disabled in **Settings -> Keybindings**:

| Action | Default |
| :--- | :--- |
| Focus Omnibox | `/` |
| Toggle Layout Edit Mode | `Ctrl+Shift+E` |
| Open Settings | `Ctrl+,` |
| Add Widget | `Ctrl+Shift+A` |
| Admin Sign-In / Account | `Ctrl+Shift+L` |
| Toggle Favorites Filter | `Ctrl+Shift+F` |

## Development

```bash
npm install
npm run build:shared && npm run build:sdk

# Terminal 1: Backend API with watch reload (port 7850)
npm run dev:backend

# Terminal 2: SolidJS 2.0 + Vite dev server (port 5173, proxies /api to 7850)
npm run dev:frontend
```

Run checks and tests across all workspaces:

```bash
npm run build && npm run typecheck && npm test
```

## Architecture

- `packages/shared`: Shared Zod schemas, built-in themes, widget manifests, grid layout collision solver, omnibox math/unit/currency parser, and JSONPath utilities.
- `packages/widget-sdk`: Theme-aware DOM UI primitives (`WidgetShell`, `StatGrid`, `ItemList`, `MediaGrid`, `SearchBar`, `ActionRow`, `Badge`, `Skeleton`, `EmptyState`, `ErrorState`) shared by built-in and custom widgets.
- `backend`: Node 24 + Hono + `node:sqlite` (WAL mode) API, declarative SSRF-guarded proxy, encrypted secret storage, ZIP package manager, and WAL backup/restore.
- `frontend`: SolidJS 2.0 + Vite + Tailwind CSS v4 single-page dashboard and custom widget runtime.
- `examples/widgets`: Packaged built-in utility widgets (`util.pomodoro`, `util.github-radar`, `util.hn-pulse`, `util.webhook-runner`) automatically discovered on startup.
