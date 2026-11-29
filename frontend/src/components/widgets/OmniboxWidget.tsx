import {
  buildSearchUrl,
  computeCurrencyConversion,
  detectDirectUrl,
  evaluateMathExpression,
  evaluateUnitConversion,
  findMatchingBangs,
  parseBangQuery,
  parseCurrencyQuery,
  type Bookmark,
  type SearchEngine,
} from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, onSettled, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import { useStartpage } from "../../stores/startpageStore";
import type { CoreWidgetProps } from "./ClockWidget";

interface HighlightSegment {
  text: string;
  matched: boolean;
}

function highlightMatch(text: string, query: string): HighlightSegment[] {
  const q = query.trim();
  if (!q) return [{ text, matched: false }];
  const lower = text.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx < 0) return [{ text, matched: false }];
  const out: HighlightSegment[] = [];
  if (idx > 0) out.push({ text: text.slice(0, idx), matched: false });
  out.push({ text: text.slice(idx, idx + q.length), matched: true });
  if (idx + q.length < text.length) {
    out.push({ text: text.slice(idx + q.length), matched: false });
  }
  return out;
}

interface OmniboxItem {
  id: string;
  kind: "answer" | "url" | "bang" | "bookmark" | "search" | "suggest";
  title: string;
  subtitle?: string;
  badge?: string;
  iconUrl?: string | null;
  isFavorite?: boolean;
  href?: string;
  copyValue?: string;
  bangPrefix?: string;
  suggestionText?: string;
}

let lastCopyAnnouncement = "";

export const OmniboxWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  const startpage = useStartpage();

  const [query, setQuery] = createSignal("");
  const [focused, setFocused] = createSignal(false);
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [copyStatus, setCopyStatus] = createSignal("");
  const [copyFeedbackState, setCopyFeedbackState] = createSignal<"idle" | "copied" | "failed">("idle");
  const [remoteSuggestions, setRemoteSuggestions] = createSignal<string[]>([]);

  let inputEl: HTMLInputElement | undefined;
  let copyResetTimer: number | undefined;
  let acDebounceTimer: number | undefined;
  let acAbort: AbortController | undefined;

  const cfg = () => props.instance.config;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;
  const placeholder = () => {
    const raw = cfg().placeholder;
    return typeof raw === "string" && raw.trim()
      ? raw
      : "Search, type a !bang, URL, math, or unit conversion...";
  };
  const autoFocusEnabled = () => cfg().autoFocus !== false;
  const showHints = () => cfg().showBangsHint !== false;

  const defaultEngine = createMemo<SearchEngine | undefined>(() => {
    const engines = startpage.state.searchEngines;
    return engines.find((e) => e.isDefault) ?? engines[0];
  });

  const activeEngine = createMemo<SearchEngine | undefined>(() => {
    const engines = startpage.state.searchEngines;
    const rawEngineId = cfg().defaultEngineId;
    const configuredId = typeof rawEngineId === "string" && rawEngineId ? rawEngineId : null;
    return (configuredId ? engines.find((e) => e.id === configuredId) : undefined) ?? defaultEngine();
  });

  const parsedBang = createMemo(() => parseBangQuery(query(), startpage.state.searchEngines));
  const bangCompletions = createMemo(() => findMatchingBangs(query(), startpage.state.searchEngines));
  const mathResult = createMemo(() => evaluateMathExpression(query()));
  const unitResult = createMemo(() => evaluateUnitConversion(query()));
  const currencyQuery = createMemo(() => parseCurrencyQuery(query()));

  // Lazily fetch cached currency rates whenever the user types a currency conversion query
  createEffect(
    () => currencyQuery(),
    (cq) => {
      if (cq) {
        void startpage.ensureCurrencyRates();
      }
    },
  );

  const currencyResult = createMemo(() => {
    const cq = currencyQuery();
    const rates = startpage.state.currencyRates;
    if (!cq || !rates) return null;
    return computeCurrencyConversion(cq, rates.base, rates.rates);
  });

  const directUrl = createMemo(() => {
    if (parsedBang() || mathResult() || unitResult() || currencyQuery()) return null;
    return detectDirectUrl(query());
  });

  const autocompleteQuery = createMemo(() => {
    if (!startpage.state.autocompleteEnabled || !focused()) return "";
    if (mathResult() || unitResult() || currencyQuery() || directUrl()) return "";
    const bang = parsedBang();
    if (bang) {
      return bang.query.trim().length >= 2 ? bang.query.trim() : "";
    }
    const raw = query().trim();
    if (!raw || raw.startsWith("!") || raw.length < 2) return "";
    return raw;
  });

  createEffect(
    () => autocompleteQuery(),
    (q) => {
      window.clearTimeout(acDebounceTimer);
      acAbort?.abort();
      if (!q) {
        setRemoteSuggestions([]);
        return;
      }

      acDebounceTimer = window.setTimeout(() => {
        const controller = new AbortController();
        acAbort = controller;
        void api
          .getAutocompleteSuggestions(q, controller.signal)
          .then((res) => {
            if (!controller.signal.aborted) {
              setRemoteSuggestions(res.enabled ? res.suggestions : []);
            }
          })
          .catch(() => {
            if (!controller.signal.aborted) {
              setRemoteSuggestions([]);
            }
          });
      }, 160);
    },
  );

  const categoryNameMap = createMemo(() => {
    const map = new Map<string, string>();
    for (const cat of startpage.state.categories) {
      map.set(cat.id, cat.name);
    }
    return map;
  });

  const matchingBookmarks = createMemo<Bookmark[]>(() => {
    const q = query().trim().toLowerCase();
    if (!q || q.startsWith("!") || mathResult() || unitResult() || currencyQuery()) return [];
    const catMap = categoryNameMap();

    return startpage.state.bookmarks
      .filter((bm) => {
        if (bm.name.toLowerCase().includes(q)) return true;
        if (bm.url.toLowerCase().includes(q)) return true;
        return bm.categoryIds.some((cid) => (catMap.get(cid) ?? "").toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(q) ? 1 : 0;
        const bStarts = b.name.toLowerCase().startsWith(q) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 6);
  });

  const suggestions = createMemo<OmniboxItem[]>(() => {
    const q = query().trim();
    if (!q) return [];
    const items: OmniboxItem[] = [];

    // 1. Instant Calculator / Unit / Currency Result
    const math = mathResult();
    if (math) {
      items.push({
        id: "answer:math",
        kind: "answer",
        title: math.formatted,
        subtitle: `= ${math.expression}`,
        badge: "Calculator",
        copyValue: String(math.value),
      });
    }

    const unit = unitResult();
    if (unit) {
      items.push({
        id: "answer:unit",
        kind: "answer",
        title: unit.formatted,
        subtitle: `${unit.fromText} -> ${unit.toUnit}`,
        badge: "Unit",
        copyValue: unit.copyValue,
      });
    }

    const curr = currencyResult();
    if (curr) {
      const staleNote = startpage.state.currencyRates?.stale ? " (cached)" : "";
      items.push({
        id: "answer:currency",
        kind: "answer",
        title: curr.formatted,
        subtitle: `${curr.fromText} via ${startpage.state.currencyRates?.provider ?? "rates"}${staleNote}`,
        badge: "Currency",
        copyValue: curr.copyValue,
      });
    } else if (currencyQuery() && startpage.state.currencyLoading) {
      items.push({
        id: "answer:currency-loading",
        kind: "answer",
        title: "Loading exchange rates...",
        subtitle: startpage.state.currencyError ?? "Fetching cached currency rates",
        badge: "Currency",
      });
    }

    // 2. Bang Autocomplete Chips (when typing "!g" without space yet)
    for (const eng of bangCompletions().slice(0, 5)) {
      if (eng.bang) {
        items.push({
          id: `bang:${eng.id}`,
          kind: "bang",
          title: `!${eng.bang}`,
          subtitle: `Search with ${eng.name} (Tab to complete)`,
          badge: eng.name,
          bangPrefix: `!${eng.bang} `,
        });
      }
    }

    // 3. Direct URL navigation
    const url = directUrl();
    if (url) {
      items.push({
        id: "direct-url",
        kind: "url",
        title: url,
        subtitle: "Open URL directly",
        badge: "Navigate",
        href: url,
      });
    }

    // 4. Matching Bookmarks
    const catMap = categoryNameMap();
    for (const bm of matchingBookmarks()) {
      const catNames = bm.categoryIds
        .map((cid) => catMap.get(cid))
        .filter((n): n is string => Boolean(n));
      items.push({
        id: `bm:${bm.id}`,
        kind: "bookmark",
        title: bm.name,
        subtitle: bm.url.replace(/^https?:\/\//, ""),
        badge: catNames[0],
        iconUrl: bm.iconPath,
        isFavorite: bm.isFavorite,
        href: bm.url,
      });
    }

    // 5. Active Search Engine or Bang Search Fallback
    const bang = parsedBang();
    const engine = bang?.engine ?? activeEngine();
    if (engine) {
      const searchTerms = bang ? bang.query : q;
      if (searchTerms || !bang) {
        items.push({
          id: `search:${engine.id}`,
          kind: "search",
          title: searchTerms ? `Search ${engine.name} for "${searchTerms}"` : `Open ${engine.name}`,
          subtitle: engine.bang ? `!${engine.bang}` : undefined,
          badge: engine.name,
          href: buildSearchUrl(engine, searchTerms),
        });
      }

      // 6. Remote Autocomplete Suggestions (when enabled)
      const currentTermLower = searchTerms.trim().toLowerCase();
      for (const term of remoteSuggestions()) {
        if (term.trim().toLowerCase() === currentTermLower) continue;
        items.push({
          id: `suggest:${term}`,
          kind: "suggest",
          title: term,
          subtitle: `Search ${engine.name} (Tab to complete)`,
          badge: "Suggest",
          href: buildSearchUrl(engine, term),
          suggestionText: term,
        });
      }
    }

    return items;
  });

  createEffect(
    () => suggestions().length,
    (len) => {
      if (selectedIndex() >= len) {
        setSelectedIndex(0);
      }
    },
  );

  // Global type-to-focus when no other input, modal, or edit mode is active
  onSettled(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (!autoFocusEnabled()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1) return;
      if (
        board.state.editMode ||
        board.state.pickerOpen ||
        board.state.settingsOpen ||
        board.state.editingInstanceId !== null ||
        app.state.loginModalOpen ||
        startpage.state.bookmarkModalOpen
      ) {
        return;
      }

      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }

      if (inputEl && document.activeElement !== inputEl) {
        inputEl.focus();
      }
    };

    const onFocusRequest = () => {
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
      }
    };

    window.addEventListener("keydown", onGlobalKeyDown);
    window.addEventListener("blomboard:focus-omnibox", onFocusRequest);
    return () => {
      window.removeEventListener("keydown", onGlobalKeyDown);
      window.removeEventListener("blomboard:focus-omnibox", onFocusRequest);
      window.clearTimeout(copyResetTimer);
      window.clearTimeout(acDebounceTimer);
      acAbort?.abort();
    };
  });

  async function copyToClipboard(text: string): Promise<void> {
    if (!text) return;
    window.clearTimeout(copyResetTimer);
    setCopyFeedbackState("idle");

    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }

    let message = ok ? "Copied" : "Copy failed";
    if (message === lastCopyAnnouncement) {
      message += "\u00A0";
    }
    lastCopyAnnouncement = message;

    setCopyFeedbackState(ok ? "copied" : "failed");
    setCopyStatus(message);

    copyResetTimer = window.setTimeout(() => {
      setCopyFeedbackState("idle");
      setCopyStatus("");
    }, 2000);
  }

  function navigate(href: string, newTab: boolean): void {
    if (newTab) {
      window.open(href, "_blank", "noopener,noreferrer");
    } else {
      window.location.href = href;
    }
  }

  function activateItem(item: OmniboxItem | undefined, newTab: boolean): void {
    if (!item) return;
    if (item.kind === "answer" && item.copyValue) {
      void copyToClipboard(item.copyValue);
      return;
    }
    if (item.kind === "bang" && item.bangPrefix) {
      setQuery(item.bangPrefix);
      setSelectedIndex(0);
      inputEl?.focus();
      return;
    }
    if (item.href) {
      navigate(item.href, newTab);
    }
  }

  function handleFormSubmit(e: SubmitEvent, newTab = false): void {
    e.preventDefault();
    const list = suggestions();
    if (list.length === 0) return;
    const item = list[selectedIndex()] ?? list[0];
    activateItem(item, newTab);
  }

  function handleInputKeyDown(e: KeyboardEvent): void {
    const list = suggestions();

    if (e.key === "ArrowDown") {
      if (list.length > 0) {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % list.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (list.length > 0) {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + list.length) % list.length);
      }
      return;
    }

    if (e.key === "Tab") {
      const bangs = bangCompletions();
      if (bangs.length > 0 && bangs[0]?.bang) {
        e.preventDefault();
        setQuery(`!${bangs[0].bang} `);
        setSelectedIndex(0);
        return;
      }
      const active = list[selectedIndex()];
      if (active?.kind === "suggest" && active.suggestionText) {
        e.preventDefault();
        const bang = parsedBang();
        setQuery(
          bang?.engine.bang ? `!${bang.engine.bang} ${active.suggestionText}` : active.suggestionText,
        );
        setSelectedIndex(0);
      }
      return;
    }

    if (e.key === "Escape") {
      if (query()) {
        e.preventDefault();
        setQuery("");
        setSelectedIndex(0);
      } else {
        inputEl?.blur();
      }
      return;
    }

    if (e.key === "Enter") {
      // IME-safe Enter handling (including Safari WebKit keyCode === 229 fallback)
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229) {
        return;
      }
      const newTab = e.ctrlKey || e.metaKey;
      const item = list[selectedIndex()] ?? list[0];
      activateItem(item, newTab);
    }
  }

  const showDropdown = () => focused() && suggestions().length > 0;
  const inputId = `omnibox-input-${props.instance.id}`;

  return (
    <article
      class="bb-widget-shell bb-omnibox-shell"
      data-frameless={frameless() ? "true" : "false"}
      style={{ overflow: "visible" }}
    >
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
          </div>
        </header>
      </Show>

      <div class="bb-widget-body flex flex-col justify-center" style={{ overflow: "visible" }}>
        <div class="relative w-full">
          <form onSubmit={(e) => handleFormSubmit(e, false)} class="flex items-stretch gap-1.5 w-full">
            <label for={inputId} class="visually-hidden">
              Search, open URL, or calculate
            </label>

            {/* Main Omnibox Input + Inline Bang Chip */}
            <div class="bb-omnibox-field flex-1">
              <Show when={parsedBang()}>
                {(bang) => (
                  <span class="bb-omnibox-bang-chip">{bang().engine.name}</span>
                )}
              </Show>
              <input
                ref={(el) => (inputEl = el)}
                id={inputId}
                type="search"
                role="combobox"
                aria-expanded={showDropdown() ? "true" : "false"}
                aria-autocomplete="list"
                autocomplete="off"
                spellcheck={false}
                class="bb-omnibox-input"
                placeholder={placeholder()}
                value={query()}
                onInput={(e) => {
                  setQuery(e.currentTarget.value);
                  setSelectedIndex(0);
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => {
                  // Allow click/mousedown on dropdown items before hiding
                  window.setTimeout(() => setFocused(false), 140);
                }}
                onKeyDown={handleInputKeyDown}
              />
            </div>

            <button
              type="submit"
              class="bb-btn-primary px-4 shrink-0"
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  const list = suggestions();
                  activateItem(list[selectedIndex()] ?? list[0], true);
                }
              }}
            >
              Go
            </button>
          </form>

          {/* Suggestions Dropdown */}
          <Show when={showDropdown()}>
            <div class="bb-omnibox-dropdown" role="listbox">
              <For each={suggestions()}>
                {(item, idx) => {
                  const isActive = () => idx() === selectedIndex();
                  return (
                    <div
                      role="option"
                      aria-selected={isActive() ? "true" : "false"}
                      class={["bb-omnibox-option", { "is-selected": isActive() }]}
                      onMouseEnter={() => setSelectedIndex(idx())}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        activateItem(item, e.button === 1 || e.ctrlKey || e.metaKey);
                      }}
                    >
                      <div class="flex items-center gap-2.5 min-w-0 flex-1">
                        <Show when={item.kind === "bookmark"}>
                          <Show
                            when={item.iconUrl}
                            fallback={
                              <span class="bb-bm-monogram shrink-0">
                                {item.title.slice(0, 1).toUpperCase()}
                              </span>
                            }
                          >
                            {(src) => (
                              <img
                                src={src()}
                                alt=""
                                class="w-4 h-4 object-contain shrink-0 rounded-sm-bb"
                              />
                            )}
                          </Show>
                        </Show>

                        <div class="min-w-0 flex-1">
                          <div
                            class={[
                              "truncate",
                              item.kind === "answer"
                                ? "text-base font-semibold font-mono-bb text-primary tabular-nums"
                                : "text-xs font-medium text-main",
                            ]}
                          >
                            <Show
                              when={item.kind === "bookmark"}
                              fallback={item.title}
                            >
                              <For each={highlightMatch(item.title, query())}>
                                {(seg) =>
                                  seg.matched ? (
                                    <mark class="bb-highlight">{seg.text}</mark>
                                  ) : (
                                    seg.text
                                  )
                                }
                              </For>
                            </Show>
                            <Show when={item.isFavorite}>
                              <span class="ml-1.5 text-primary text-[11px]" title="Favorite">
                                ★
                              </span>
                            </Show>
                          </div>
                          <Show when={item.subtitle}>
                            <div class="text-[11px] text-tertiary truncate">{item.subtitle}</div>
                          </Show>
                        </div>
                      </div>

                      <div class="flex items-center gap-2 shrink-0">
                        <Show when={item.kind === "answer" && item.copyValue}>
                          <span class="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              class="bb-btn py-1 px-2 text-[11px] min-w-[24px] min-h-[24px]"
                              data-copied={copyFeedbackState() === "copied" ? "" : undefined}
                              data-failed={copyFeedbackState() === "failed" ? "" : undefined}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void copyToClipboard(item.copyValue!);
                              }}
                            >
                              {copyFeedbackState() === "copied" ? "Copied" : "Copy"}
                            </button>
                            <span class="visually-hidden" role="status">
                              {copyStatus()}
                            </span>
                          </span>
                        </Show>
                        <Show when={item.badge}>
                          <span class="bb-ui-badge">{item.badge}</span>
                        </Show>
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </Show>

          {/* Optional Quick !bang Hints */}
          <Show when={showHints() && !showDropdown() && startpage.state.searchEngines.some((e) => e.bang)}>
            <div class="flex flex-wrap items-center gap-1.5 mt-2">
              <For each={startpage.state.searchEngines.filter((e) => e.bang).slice(0, 6)}>
                {(eng) => (
                  <button
                    type="button"
                    class="bb-bang-hint-btn"
                    onClick={() => {
                      setQuery(`!${eng.bang} `);
                      inputEl?.focus();
                    }}
                  >
                    <span class="font-mono-bb text-primary">!{eng.bang}</span>
                    <span>{eng.name}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
      </div>
    </article>
  );
};
