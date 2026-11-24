import type { NoteSketchItem, NoteTodoItem } from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import type { CoreWidgetProps } from "./ClockWidget";

type NotesTab = "notes" | "todos" | "sketch";

interface SketchStroke {
  color: string;
  width: number;
  points: Array<[number, number]>;
}

const SVG_W = 600;
const SVG_H = 340;

const STROKE_COLORS = [
  { id: "ink", label: "Text", css: "var(--text)" },
  { id: "primary", label: "Accent", css: "var(--primary-color)" },
  { id: "blue", label: "Blue", css: "var(--blue)" },
  { id: "green", label: "Green", css: "var(--green)" },
  { id: "orange", label: "Orange", css: "var(--orange)" },
  { id: "red", label: "Red", css: "var(--red)" },
] as const;

const STROKE_WIDTHS = [2, 4, 8] as const;

function resolveCssColor(cssVar: string): string {
  const match = cssVar.match(/^var\((--[a-z-]+)\)$/);
  if (!match) return cssVar;
  const computed = getComputedStyle(document.documentElement).getPropertyValue(match[1]!).trim();
  return computed || "#d4741a";
}

function strokeToSvgPathD(points: ReadonlyArray<[number, number]>): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const [x, y] = points[0]!;
    return `M${x} ${y} L${x + 0.1} ${y + 0.1}`;
  }
  let d = `M${points[0]![0]} ${points[0]![1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[i + 1]!;
    const mx = Math.round(((x1 + x2) / 2) * 10) / 10;
    const my = Math.round(((y1 + y2) / 2) * 10) / 10;
    d += ` Q${x1} ${y1} ${mx} ${my}`;
  }
  const last = points[points.length - 1]!;
  d += ` L${last[0]} ${last[1]}`;
  return d;
}

function serializeStrokesToSvg(strokes: readonly SketchStroke[]): string {
  const paths = strokes
    .map((s) => {
      const d = strokeToSvgPathD(s.points);
      if (!d) return "";
      const color = resolveCssColor(s.color);
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .filter(Boolean)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}">${paths}</svg>`;
}

function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type TodoTextSegment =
  | { kind: "text"; text: string }
  | { kind: "link"; label: string; href: string };

function sanitizeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Not a valid URL
  }
  return null;
}

function parseTodoSegments(text: string): TodoTextSegment[] {
  const regex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/gi;
  const segments: TodoTextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, match.index) });
    }

    if (match[1] && match[2]) {
      const href = sanitizeHttpUrl(match[2]);
      if (href) {
        segments.push({ kind: "link", label: match[1], href });
      } else {
        segments.push({ kind: "text", text: match[0] });
      }
      lastIndex = match.index + match[0].length;
    } else if (match[3]) {
      let rawUrl = match[3];
      let trailing = "";
      while (/[.,;:!?)]$/.test(rawUrl)) {
        if (rawUrl.endsWith(")")) {
          const opens = (rawUrl.match(/\(/g) ?? []).length;
          const closes = (rawUrl.match(/\)/g) ?? []).length;
          if (closes <= opens) break;
        }
        trailing = rawUrl.slice(-1) + trailing;
        rawUrl = rawUrl.slice(0, -1);
      }

      const href = sanitizeHttpUrl(rawUrl);
      if (href) {
        segments.push({ kind: "link", label: rawUrl, href });
      } else {
        segments.push({ kind: "text", text: rawUrl });
      }
      if (trailing) {
        segments.push({ kind: "text", text: trailing });
      }
      lastIndex = match.index + match[0].length;
    }
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ kind: "text", text }];
}

function handlePasteLinkOnSelection(
  e: ClipboardEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement },
  currentValue: string,
  onUpdate: (next: string) => void,
): void {
  const el = e.currentTarget;
  if (el.readOnly || el.disabled) return;

  const start = el.selectionStart;
  const end = el.selectionEnd;
  if (start === null || end === null || end <= start) return;

  const pasted = (e.clipboardData?.getData("text/plain") ?? "").trim();
  if (!pasted || /\s/.test(pasted)) return;
  const href = sanitizeHttpUrl(pasted);
  if (!href) return;

  const selected = currentValue.slice(start, end);
  if (selected.includes("\n") || selected.includes("\r")) return;

  const trimmed = selected.trim();
  if (!trimmed || sanitizeHttpUrl(trimmed) !== null) return;

  const leadingWs = selected.match(/^\s*/)?.[0] ?? "";
  const trailingWs = selected.match(/\s*$/)?.[0] ?? "";
  const wrapped = `${leadingWs}[${trimmed}](${href})${trailingWs}`;
  const nextValue = currentValue.slice(0, start) + wrapped + currentValue.slice(end);
  const maxLen = el.maxLength;
  if (maxLen > 0 && nextValue.length > maxLen) return;

  e.preventDefault();
  onUpdate(nextValue);

  const cursorPos = start + leadingWs.length + trimmed.length + href.length + 4;
  queueMicrotask(() => {
    el.setSelectionRange(cursorPos, cursorPos);
  });
}

const InlineLinkText: Component<{ text: string }> = (props) => (
  <For each={parseTodoSegments(props.text)}>
    {(seg) =>
      seg.kind === "link" ? (
        <a href={seg.href} class="text-primary underline hover:opacity-85">
          {seg.label}
        </a>
      ) : (
        seg.text
      )
    }
  </For>
);

// Safe lightweight Markdown line renderer (zero innerHTML)
const SafeMarkdownPreview: Component<{ text: string }> = (props) => {
  const lines = createMemo(() => props.text.split("\n"));

  return (
    <div class="flex flex-col gap-1.5 text-xs text-main leading-relaxed">
      <For each={lines()}>
        {(line) => {
          const trimmed = line.trim();
          if (!trimmed) return <div class="h-1.5" />;
          if (trimmed.startsWith("### ")) {
            return (
              <h4 class="text-xs font-semibold text-main mt-1">
                <InlineLinkText text={trimmed.slice(4)} />
              </h4>
            );
          }
          if (trimmed.startsWith("## ")) {
            return (
              <h3 class="text-sm font-semibold text-main mt-1">
                <InlineLinkText text={trimmed.slice(3)} />
              </h3>
            );
          }
          if (trimmed.startsWith("# ")) {
            return (
              <h2 class="text-base font-bold text-main mt-1">
                <InlineLinkText text={trimmed.slice(2)} />
              </h2>
            );
          }
          if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
            return (
              <div class="flex gap-1.5 pl-1">
                <span class="text-primary">•</span>
                <span>
                  <InlineLinkText text={trimmed.slice(2)} />
                </span>
              </div>
            );
          }
          return (
            <p class="m-0 whitespace-pre-wrap">
              <InlineLinkText text={line} />
            </p>
          );
        }}
      </For>
    </div>
  );
};

export const NotesWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  const isAdmin = () => Boolean(app.state.auth?.authenticated);
  const cfg = () => props.instance.config;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;

  const defaultTab = (): NotesTab => {
    const mode = cfg().mode;
    if (mode === "todos" || mode === "sketch") return mode;
    return "notes";
  };

  const [activeTab, setActiveTab] = createSignal<NotesTab>(defaultTab());
  const [pinning, setPinning] = createSignal(false);
  const [previewMarkdown, setPreviewMarkdown] = createSignal(false);
  const [content, setContent] = createSignal("");
  const [todos, setTodos] = createSignal<NoteTodoItem[]>([]);
  const [sketches, setSketches] = createSignal<NoteSketchItem[]>([]);
  const [newTodoText, setNewTodoText] = createSignal("");
  const [saveState, setSaveState] = createSignal<"idle" | "saving" | "saved" | "error">("idle");

  const isPinnedTab = () => activeTab() === defaultTab();

  async function handlePinActiveTab(): Promise<void> {
    if (!isAdmin() || isPinnedTab() || pinning()) return;
    setPinning(true);
    try {
      await board.updateInstance(props.instance.id, {
        config: { ...cfg(), mode: activeTab() },
      });
    } finally {
      setPinning(false);
    }
  }

  // Sketchpad state
  const [strokes, setStrokes] = createSignal<SketchStroke[]>([]);
  const [sketchUndoStack, setSketchUndoStack] = createSignal<SketchStroke[][]>([]);
  const [sketchRedoStack, setSketchRedoStack] = createSignal<SketchStroke[][]>([]);
  const [activeStroke, setActiveStroke] = createSignal<SketchStroke | null>(null);
  const [brushColor, setBrushColor] = createSignal<string>("var(--text)");
  const [brushWidth, setBrushWidth] = createSignal<number>(4);
  const [sketchTitle, setSketchTitle] = createSignal("");
  let svgEl: SVGSVGElement | undefined;
  let sketchAreaEl: HTMLDivElement | undefined;
  let saveTimer: number | undefined;

  async function loadNote(): Promise<void> {
    try {
      const res = await api.getNote(props.instance.id);
      setContent(res.note.content);
      setTodos(res.note.todos);
      setSketches(res.note.sketches);
    } catch {
      // Ignore initial load error if uninitialized
    }
  }

  createEffect(
    () => props.instance.id,
    () => {
      void loadNote();
    },
  );

  createEffect(
    () => defaultTab(),
    (mode) => {
      setActiveTab(mode);
    },
  );

  function commitStrokes(next: SketchStroke[]): void {
    setSketchUndoStack((prev) => [...prev.slice(-49), strokes()]);
    setSketchRedoStack([]);
    setStrokes(next);
  }

  function undoSketch(): void {
    const stack = sketchUndoStack();
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1]!;
    setSketchUndoStack(stack.slice(0, -1));
    setSketchRedoStack((prev) => [...prev.slice(-49), strokes()]);
    setStrokes(previous);
  }

  function redoSketch(): void {
    const stack = sketchRedoStack();
    if (stack.length === 0) return;
    const next = stack[stack.length - 1]!;
    setSketchRedoStack(stack.slice(0, -1));
    setSketchUndoStack((prev) => [...prev.slice(-49), strokes()]);
    setStrokes(next);
  }

  function clearSketch(): void {
    if (strokes().length === 0) return;
    commitStrokes([]);
  }

  onSettled(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab() !== "sketch" || !isAdmin() || board.state.editMode) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
      }

      const activeEl = document.activeElement;
      const isFocusedHere = Boolean(sketchAreaEl && activeEl && sketchAreaEl.contains(activeEl));
      const isGlobalNeutral = !activeEl || activeEl === document.body;
      if (!isFocusedHere && !isGlobalNeutral) return;

      const lower = e.key.toLowerCase();
      if (lower === "z" && !e.shiftKey) {
        if (sketchUndoStack().length > 0) {
          e.preventDefault();
          e.stopPropagation();
          undoSketch();
        }
      } else if ((lower === "z" && e.shiftKey) || lower === "y") {
        if (sketchRedoStack().length > 0) {
          e.preventDefault();
          e.stopPropagation();
          redoSketch();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(saveTimer);
    };
  });

  async function persistNow(patch?: {
    content?: string;
    todos?: NoteTodoItem[];
    sketches?: NoteSketchItem[];
  }): Promise<void> {
    if (!isAdmin()) return;
    setSaveState("saving");
    try {
      const res = await api.saveNote(props.instance.id, {
        content: patch?.content ?? content(),
        todos: patch?.todos ?? todos(),
        sketches: patch?.sketches ?? sketches(),
      });
      setSketches(res.note.sketches);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 1500);
    } catch {
      setSaveState("error");
    }
  }

  function scheduleTextSave(nextText: string): void {
    setContent(nextText);
    if (!isAdmin()) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void persistNow({ content: nextText }), 500);
  }

  function handleAddTodo(e: SubmitEvent): void {
    e.preventDefault();
    const text = newTodoText().trim();
    if (!text || !isAdmin()) return;
    const next = [...todos(), { id: crypto.randomUUID(), text, done: false }];
    setTodos(next);
    setNewTodoText("");
    void persistNow({ todos: next });
  }

  function toggleTodo(id: string): void {
    if (!isAdmin()) return;
    const next = todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    setTodos(next);
    void persistNow({ todos: next });
  }

  async function handleTodoLinkClick(
    todo: NoteTodoItem,
    href: string,
    e: MouseEvent,
  ): Promise<void> {
    e.stopPropagation();
    const isPlainClick =
      e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;

    if (isPlainClick) {
      e.preventDefault();
      if (!todo.done && isAdmin()) {
        const next = todos().map((t) => (t.id === todo.id ? { ...t, done: true } : t));
        setTodos(next);
        await persistNow({ todos: next });
      }
      window.location.href = href;
      return;
    }

    if (!todo.done && isAdmin()) {
      const next = todos().map((t) => (t.id === todo.id ? { ...t, done: true } : t));
      setTodos(next);
      void persistNow({ todos: next });
    }
  }

  function deleteTodo(id: string): void {
    if (!isAdmin()) return;
    const next = todos().filter((t) => t.id !== id);
    setTodos(next);
    void persistNow({ todos: next });
  }

  // Sketch pointer handlers
  function getSvgPoint(e: PointerEvent): [number, number] | null {
    if (!svgEl) return null;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * SVG_W * 10) / 10;
    const y = Math.round(((e.clientY - rect.top) / rect.height) * SVG_H * 10) / 10;
    return [Math.max(0, Math.min(SVG_W, x)), Math.max(0, Math.min(SVG_H, y))];
  }

  function onSketchPointerDown(e: PointerEvent): void {
    if (!isAdmin() || e.button !== 0) return;
    const pt = getSvgPoint(e);
    if (!pt) return;
    sketchAreaEl?.focus({ preventScroll: true });
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setActiveStroke({
      color: brushColor(),
      width: brushWidth(),
      points: [pt],
    });
  }

  function onSketchPointerMove(e: PointerEvent): void {
    const current = activeStroke();
    if (!current) return;
    const pt = getSvgPoint(e);
    if (!pt) return;
    const last = current.points[current.points.length - 1];
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 2.2) return;
    setActiveStroke({
      ...current,
      points: [...current.points, pt],
    });
  }

  function onSketchPointerUp(): void {
    const finished = activeStroke();
    if (!finished) return;
    setActiveStroke(null);
    commitStrokes([...strokes(), finished]);
  }

  function handleSaveSketch(): void {
    if (!isAdmin() || strokes().length === 0) return;
    const svg = serializeStrokesToSvg(strokes());
    const item: NoteSketchItem = {
      id: crypto.randomUUID(),
      title: sketchTitle().trim() || `Sketch ${sketches().length + 1}`,
      svg,
      updatedAt: Date.now(),
    };
    const next = [item, ...sketches()];
    setSketches(next);
    setStrokes([]);
    setSketchUndoStack([]);
    setSketchRedoStack([]);
    setSketchTitle("");
    void persistNow({ sketches: next });
  }

  function handleDeleteSketch(id: string): void {
    if (!isAdmin()) return;
    const next = sketches().filter((s) => s.id !== id);
    setSketches(next);
    void persistNow({ sketches: next });
  }

  const completedTodos = () => todos().filter((t) => t.done).length;

  return (
    <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
          </div>
          <div class="bb-widget-header-actions">
            <Show when={saveState() === "saving"}>
              <span class="text-[11px] text-tertiary">Saving...</span>
            </Show>
            <Show when={saveState() === "saved"}>
              <span class="text-[11px] text-success">Saved</span>
            </Show>
            <Show when={saveState() === "error"}>
              <span class="text-[11px] text-danger">Save failed</span>
            </Show>
          </div>
        </header>
      </Show>

      <div class="bb-widget-body flex flex-col gap-2.5">
        {/* Compact tab switcher */}
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1">
            <button
              type="button"
              class={["bb-filter-chip", { "is-active": activeTab() === "notes" }]}
              onClick={() => setActiveTab("notes")}
            >
              Notes
            </button>
            <button
              type="button"
              class={["bb-filter-chip", { "is-active": activeTab() === "todos" }]}
              onClick={() => setActiveTab("todos")}
            >
              Todos{todos().length > 0 ? ` (${completedTodos()}/${todos().length})` : ""}
            </button>
            <button
              type="button"
              class={["bb-filter-chip", { "is-active": activeTab() === "sketch" }]}
              onClick={() => setActiveTab("sketch")}
            >
              Sketch{sketches().length > 0 ? ` (${sketches().length})` : ""}
            </button>
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <Show when={activeTab() === "notes"}>
              <button
                type="button"
                class="bb-filter-chip"
                onClick={() => setPreviewMarkdown((v) => !v)}
              >
                {previewMarkdown() ? "Edit" : "Preview"}
              </button>
            </Show>

            <Show when={isAdmin()}>
              <button
                type="button"
                disabled={pinning()}
                aria-pressed={isPinnedTab() ? "true" : "false"}
                title={
                  isPinnedTab()
                    ? "Pinned as default tab"
                    : `Pin ${activeTab()} as default tab`
                }
                aria-label={
                  isPinnedTab()
                    ? "Pinned as default tab"
                    : `Pin ${activeTab()} as default tab`
                }
                class={["bb-filter-chip px-1.5", { "is-active": isPinnedTab() }]}
                onClick={() => void handlePinActiveTab()}
              >
                <svg
                  viewBox="0 0 16 16"
                  width="12"
                  height="12"
                  fill={isPinnedTab() ? "currentColor" : "none"}
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9.8 2.2 13.8 6.2 12.4 7.6 11.4 7.1 8.9 9.6 9.4 11.6 8 13 5.2 10.2 2.2 13.8 5.8 10.8 3 8 4.4 6.6 6.4 7.1 8.9 4.6 8.4 3.6Z" />
                </svg>
              </button>
            </Show>
          </div>
        </div>

        <Switch>
          {/* Markdown Notes Tab */}
          <Match when={activeTab() === "notes"}>
            <Show
              when={!previewMarkdown()}
              fallback={
                <div class="flex-1 border border-line bg-canvas p-3 rounded-control overflow-auto">
                  <Show
                    when={content().trim()}
                    fallback={<span class="text-xs text-tertiary">Nothing written yet.</span>}
                  >
                    <SafeMarkdownPreview text={content()} />
                  </Show>
                </div>
              }
            >
              <textarea
                class="bb-input flex-1 min-h-28 resize-none text-xs leading-relaxed"
                placeholder={isAdmin() ? "Write markdown notes..." : "Sign in as admin to edit notes."}
                readonly={!isAdmin()}
                value={content()}
                onInput={(e) => scheduleTextSave(e.currentTarget.value)}
                onPaste={(e) => handlePasteLinkOnSelection(e, content(), scheduleTextSave)}
              />
            </Show>
          </Match>

          {/* Todos Tab */}
          <Match when={activeTab() === "todos"}>
            <div class="flex flex-col gap-2 flex-1 min-h-0">
              <Show when={isAdmin()}>
                <form onSubmit={handleAddTodo} class="flex gap-1.5">
                  <input
                    type="text"
                    class="bb-input py-1.5 text-xs flex-1"
                    placeholder="Add a task (supports URLs or [label](https://...))..."
                    maxlength={400}
                    value={newTodoText()}
                    onInput={(e) => setNewTodoText(e.currentTarget.value)}
                    onPaste={(e) => handlePasteLinkOnSelection(e, newTodoText(), setNewTodoText)}
                  />
                  <button type="submit" class="bb-btn-primary py-1.5 px-3 text-xs">
                    Add
                  </button>
                </form>
              </Show>

              <ul class="flex flex-col gap-1.5 list-none m-0 p-0">
                <For
                  each={todos()}
                  fallback={<li class="text-xs text-tertiary py-2">No tasks yet.</li>}
                >
                  {(todo) => (
                    <li
                      class={[
                        "flex items-center justify-between gap-2 px-2.5 py-1.5 border border-line rounded-control",
                        frameless() ? "bg-surface" : "bg-surface-light",
                      ]}
                    >
                      <div class="flex items-center gap-2 flex-1 min-w-0">
                        <input
                          type="checkbox"
                          class="shrink-0 cursor-pointer"
                          aria-label={`Mark "${todo.text}" as ${todo.done ? "incomplete" : "complete"}`}
                          disabled={!isAdmin()}
                          checked={todo.done}
                          onChange={() => toggleTodo(todo.id)}
                        />
                        <span
                          class={[
                            "text-xs truncate flex-1 min-w-0",
                            todo.done ? "line-through text-tertiary" : "text-main",
                          ]}
                        >
                          <For each={parseTodoSegments(todo.text)}>
                            {(seg) =>
                              seg.kind === "link" ? (
                                <a
                                  href={seg.href}
                                  class="text-primary underline hover:opacity-85"
                                  onClick={(e) => void handleTodoLinkClick(todo, seg.href, e)}
                                >
                                  {seg.label}
                                </a>
                              ) : (
                                <span
                                  class={isAdmin() ? "cursor-pointer" : undefined}
                                  onClick={() => toggleTodo(todo.id)}
                                >
                                  {seg.text}
                                </span>
                              )
                            }
                          </For>
                        </span>
                      </div>
                      <Show when={isAdmin()}>
                        <button
                          type="button"
                          aria-label={`Delete ${todo.text}`}
                          class="text-xs text-tertiary hover:text-danger px-1"
                          onClick={() => deleteTodo(todo.id)}
                        >
                          ×
                        </button>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          </Match>

          {/* SVG Sketchpad Tab */}
          <Match when={activeTab() === "sketch"}>
            <div
              ref={(el) => (sketchAreaEl = el)}
              tabindex={-1}
              class="flex flex-col gap-2.5 outline-none"
            >
              <Show when={isAdmin()}>
                {/* Brush toolbar */}
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-1">
                    <For each={STROKE_COLORS}>
                      {(c) => (
                        <button
                          type="button"
                          title={c.label}
                          aria-label={`${c.label} brush color`}
                          class={[
                            "w-5 h-5 rounded-sm-bb border",
                            brushColor() === c.css ? "border-primary ring-1 ring-[var(--primary-color)]" : "border-line",
                          ]}
                          style={{ "background-color": c.css }}
                          onClick={() => setBrushColor(c.css)}
                        />
                      )}
                    </For>
                  </div>

                  <div class="flex items-center gap-1">
                    <For each={STROKE_WIDTHS}>
                      {(w) => (
                        <button
                          type="button"
                          class={[
                            "bb-filter-chip py-0.5 px-1.5 font-mono-bb",
                            { "is-active": brushWidth() === w },
                          ]}
                          onClick={() => setBrushWidth(w)}
                        >
                          {w}px
                        </button>
                      )}
                    </For>
                    <button
                      type="button"
                      disabled={sketchUndoStack().length === 0}
                      title="Undo (Ctrl+Z)"
                      class="bb-filter-chip py-0.5 px-2"
                      onClick={undoSketch}
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      disabled={sketchRedoStack().length === 0}
                      title="Redo (Ctrl+Y)"
                      class="bb-filter-chip py-0.5 px-2"
                      onClick={redoSketch}
                    >
                      Redo
                    </button>
                    <button
                      type="button"
                      disabled={strokes().length === 0}
                      class="bb-filter-chip py-0.5 px-2"
                      onClick={clearSketch}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* Drawing SVG Surface */}
                <svg
                  ref={(el) => (svgEl = el)}
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  class="bb-sketch-canvas"
                  onPointerDown={onSketchPointerDown}
                  onPointerMove={onSketchPointerMove}
                  onPointerUp={onSketchPointerUp}
                  onPointerCancel={onSketchPointerUp}
                >
                  <For each={strokes()}>
                    {(s) => (
                      <path
                        d={strokeToSvgPathD(s.points)}
                        fill="none"
                        stroke={s.color}
                        stroke-width={s.width}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    )}
                  </For>
                  <Show when={activeStroke()}>
                    {(s) => (
                      <path
                        d={strokeToSvgPathD(s().points)}
                        fill="none"
                        stroke={s().color}
                        stroke-width={s().width}
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    )}
                  </Show>
                </svg>

                <div class="flex items-center gap-2">
                  <input
                    type="text"
                    class="bb-input py-1 text-xs flex-1"
                    placeholder="Sketch title (optional)..."
                    maxlength={120}
                    value={sketchTitle()}
                    onInput={(e) => setSketchTitle(e.currentTarget.value)}
                  />
                  <button
                    type="button"
                    disabled={strokes().length === 0}
                    class="bb-btn-primary py-1.5 px-3 text-xs shrink-0"
                    onClick={handleSaveSketch}
                  >
                    Save SVG
                  </button>
                </div>
              </Show>

              {/* Saved SVG Sketches */}
              <Show when={sketches().length > 0}>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <For each={sketches()}>
                    {(sketch) => (
                      <figure class="m-0 border border-line bg-canvas rounded-control overflow-hidden flex flex-col">
                        <img
                          src={svgToDataUri(sketch.svg)}
                          alt={sketch.title}
                          class="w-full aspect-[15/9] object-contain bg-canvas"
                        />
                        <figcaption class="flex items-center justify-between gap-2 px-2 py-1 border-t border-line bg-surface text-[11px]">
                          <span class="truncate text-secondary">{sketch.title}</span>
                          <Show when={isAdmin()}>
                            <button
                              type="button"
                              class="text-tertiary hover:text-danger"
                              onClick={() => handleDeleteSketch(sketch.id)}
                            >
                              Delete
                            </button>
                          </Show>
                        </figcaption>
                      </figure>
                    )}
                  </For>
                </div>
              </Show>

              <Show when={!isAdmin() && sketches().length === 0}>
                <div class="bb-ui-empty">
                  <p class="bb-ui-empty-title">No sketches saved</p>
                </div>
              </Show>
            </div>
          </Match>
        </Switch>
      </div>
    </article>
  );
};
