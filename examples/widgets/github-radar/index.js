function safeHttpUrl(raw) {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return undefined;
}

function sanitizeRepoSlug(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, "");
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(cleaned)) {
    return "";
  }
  return cleaned;
}

function formatCompactCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function formatShortDate(iso) {
  if (typeof iso !== "string" || !iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function mount(container, sdk) {
  const cfg = sdk.config();
  const repoSlug = sanitizeRepoSlug(cfg.repo || "solidjs/solid");
  const releaseLimit = Math.max(1, Math.min(10, Number(cfg.releaseCount) || 5));
  const viewMode = typeof cfg.viewMode === "string" ? cfg.viewMode : "combined";
  const showDescription = cfg.showDescription !== false;

  let destroyed = false;
  let loading = true;
  let errorMsg = null;
  let repoData = null;
  let releases = [];
  let cacheHeader = "";
  let requestSeq = 0;

  async function loadData(bypassCache = false) {
    if (destroyed) return;
    if (!repoSlug) {
      loading = false;
      errorMsg = "Invalid repository format. Use owner/repo in widget Options.";
      render();
      return;
    }

    const seq = ++requestSeq;
    loading = true;
    errorMsg = null;
    render();

    try {
      const wantStats = viewMode !== "releases";
      const wantReleases = viewMode !== "stats";

      const tasks = [];
      if (wantStats) {
        tasks.push(
          sdk.proxyFetch("repo", { pathSuffix: repoSlug, bypassCache }).then(async (res) => {
            cacheHeader = res.headers.get("x-blomboard-cache") || "";
            const body = await res.json().catch(() => null);
            if (!res.ok) {
              const detail =
                (body && typeof body.message === "string" && body.message) ||
                (body && typeof body.error === "string" && body.error) ||
                `Upstream returned HTTP ${res.status}`;
              throw new Error(detail);
            }
            return body;
          }),
        );
      } else {
        tasks.push(Promise.resolve(null));
      }

      if (wantReleases) {
        tasks.push(
          sdk
            .proxyFetch("releases", {
              pathSuffix: `${repoSlug}/releases`,
              query: { per_page: releaseLimit },
              bypassCache,
            })
            .then(async (res) => {
              const body = await res.json().catch(() => null);
              if (!res.ok) {
                if (res.status === 404) return [];
                const detail =
                  (body && typeof body.message === "string" && body.message) ||
                  (body && typeof body.error === "string" && body.error) ||
                  `Releases returned HTTP ${res.status}`;
                throw new Error(detail);
              }
              return Array.isArray(body) ? body : [];
            }),
        );
      } else {
        tasks.push(Promise.resolve([]));
      }

      const [nextRepo, nextReleases] = await Promise.all(tasks);
      if (destroyed || seq !== requestSeq) return;

      // Graceful preview fallback when running inside Code Editor without a board instance
      if (nextRepo && nextRepo.preview === true) {
        repoData = {
          full_name: repoSlug,
          description: "Preview placeholder (save and add to board for live proxied GitHub data).",
          stargazers_count: 34200,
          forks_count: 980,
          open_issues_count: 64,
          html_url: `https://github.com/${repoSlug}`,
          language: "TypeScript",
        };
        releases = [
          {
            tag_name: "v2.0.0-preview",
            name: "Preview Release",
            published_at: new Date().toISOString(),
            html_url: `https://github.com/${repoSlug}/releases`,
          },
        ];
      } else {
        repoData = nextRepo;
        releases = Array.isArray(nextReleases) ? nextReleases.slice(0, releaseLimit) : [];
      }
    } catch (err) {
      if (destroyed || seq !== requestSeq) return;
      errorMsg = err instanceof Error ? err.message : "Failed to load repository data.";
    } finally {
      if (!destroyed && seq === requestSeq) {
        loading = false;
        render();
      }
    }
  }

  function renderBody() {
    const root = document.createElement("div");
    root.className = "ghr-root";

    if (errorMsg) {
      root.appendChild(
        sdk.ui.ErrorState({
          title: "Repository fetch failed",
          message: errorMsg,
          retryLabel: "Retry",
          onRetry: () => void loadData(),
        }),
      );
      return root;
    }

    if (loading && !repoData && releases.length === 0) {
      root.appendChild(sdk.ui.Skeleton({ variant: "cards", lines: 3 }));
      return root;
    }

    if (repoData && viewMode !== "releases") {
      if (showDescription && typeof repoData.description === "string" && repoData.description.trim()) {
        const desc = document.createElement("p");
        desc.className = "ghr-desc";
        // Safe textContent rendering against untrusted repo descriptions
        desc.textContent = repoData.description.trim().slice(0, 240);
        root.appendChild(desc);
      }

      const repoHref = safeHttpUrl(repoData.html_url);
      root.appendChild(
        sdk.ui.StatGrid({
          columns: 3,
          items: [
            {
              label: "Stars",
              value: formatCompactCount(repoData.stargazers_count),
              tone: "primary",
              href: repoHref,
              newTab: true,
            },
            {
              label: "Issues",
              value: formatCompactCount(repoData.open_issues_count),
              tone: "warning",
              href: repoHref ? `${repoHref}/issues` : undefined,
              newTab: true,
            },
            {
              label: "Forks",
              value: formatCompactCount(repoData.forks_count),
              tone: "default",
              href: repoHref ? `${repoHref}/forks` : undefined,
              newTab: true,
            },
          ],
        }),
      );
    }

    if (viewMode !== "stats") {
      const listWrap = document.createElement("div");
      listWrap.className = "ghr-list-wrap";
      if (releases.length === 0) {
        listWrap.appendChild(
          sdk.ui.EmptyState({
            title: "No releases published",
            description: `No releases found for ${repoSlug}.`,
          }),
        );
      } else {
        listWrap.appendChild(
          sdk.ui.ItemList({
            compact: true,
            items: releases.map((rel) => {
              const tag =
                typeof rel?.tag_name === "string" && rel.tag_name.trim()
                  ? rel.tag_name.trim().slice(0, 40)
                  : "release";
              const title =
                typeof rel?.name === "string" && rel.name.trim()
                  ? rel.name.trim().slice(0, 90)
                  : tag;
              return {
                title,
                subtitle: title !== tag ? tag : undefined,
                meta: formatShortDate(rel?.published_at || rel?.created_at),
                badge: rel?.prerelease ? "pre" : undefined,
                badgeTone: "warning",
                href: safeHttpUrl(rel?.html_url),
                newTab: true,
              };
            }),
          }),
        );
      }
      root.appendChild(listWrap);
    }

    return root;
  }

  function render() {
    if (destroyed) return;
    const footer = document.createElement("div");
    footer.className = "ghr-footer";

    if (cacheHeader) {
      const cacheNote = document.createElement("span");
      cacheNote.className = "ghr-cache-note";
      cacheNote.textContent = `Proxy cache: ${cacheHeader}`;
      footer.appendChild(cacheNote);
    }

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "ghr-refresh-btn";
    refreshBtn.disabled = loading;
    refreshBtn.textContent = loading ? "Refreshing..." : "Refresh";
    refreshBtn.title = "Bypass proxy cache and fetch fresh GitHub data";
    refreshBtn.onclick = () => void loadData(true);
    footer.appendChild(refreshBtn);

    container.replaceChildren(
      sdk.ui.WidgetShell({
        title: sdk.title(),
        subtitle: repoSlug || undefined,
        badge:
          repoData && typeof repoData.language === "string" && repoData.language
            ? sdk.ui.Badge({ text: repoData.language.slice(0, 24), tone: "info" })
            : undefined,
        frameless: sdk.frameless(),
        onRefresh: () => void loadData(false),
        content: renderBody(),
        footer,
      }),
    );
  }

  void loadData();

  return () => {
    destroyed = true;
    requestSeq += 1;
  };
}
