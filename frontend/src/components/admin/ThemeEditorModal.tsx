import type { ThemeDefinition, ThemeVariables } from "@blomboard/shared";
import { createEffect, createSignal, For, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { applyThemeToDocument, applyThemeVariablesPreview } from "../../lib/theme";
import { useApp } from "../../stores/appStore";
import { Dialog } from "../ui/Dialog";

export interface ThemeEditorSeed {
  mode: "create" | "edit";
  editingId?: string;
  name: string;
  colorMode: "light" | "dark";
  variables: ThemeVariables;
}

export interface ThemeEditorModalProps {
  open: boolean;
  seed: ThemeEditorSeed | null;
  onClose: () => void;
  onSaved: (theme: ThemeDefinition, themes: ThemeDefinition[], activate: boolean) => void;
}

const VARIABLE_GROUPS: Array<{
  title: string;
  fields: Array<{ key: keyof ThemeVariables; label: string }>;
}> = [
  {
    title: "Accent",
    fields: [
      { key: "primaryColor", label: "Primary" },
      { key: "primaryHover", label: "Primary hover" },
      { key: "primaryText", label: "Primary text" },
      { key: "tagText", label: "Tag text" },
    ],
  },
  {
    title: "Surfaces & Borders",
    fields: [
      { key: "background", label: "Background" },
      { key: "surface", label: "Surface" },
      { key: "surfaceHover", label: "Surface hover" },
      { key: "surfaceLight", label: "Surface light" },
      { key: "surfaceLightHover", label: "Surface light hover" },
      { key: "border", label: "Border" },
    ],
  },
  {
    title: "Typography",
    fields: [
      { key: "text", label: "Primary text" },
      { key: "textSecondary", label: "Secondary text" },
      { key: "textTertiary", label: "Muted text" },
    ],
  },
  {
    title: "Semantic",
    fields: [
      { key: "green", label: "Success (green)" },
      { key: "orange", label: "Warning (orange)" },
      { key: "red", label: "Danger (red)" },
      { key: "blue", label: "Info (blue)" },
    ],
  },
];

function toHexPickerValue(raw: string): string {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return "#888888";
}

export const ThemeEditorModal: Component<ThemeEditorModalProps> = (props) => {
  const app = useApp();

  const [name, setName] = createSignal("");
  const [colorMode, setColorMode] = createSignal<"light" | "dark">("dark");
  const [vars, setVars] = createSignal<ThemeVariables>({ ...app.activeTheme().variables });
  const [activateOnSave, setActivateOnSave] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  createEffect(
    () => ({ open: props.open, seed: props.seed }),
    ({ open, seed }) => {
      if (!open || !seed) return;
      setName(seed.name);
      setColorMode(seed.colorMode);
      setVars({ ...seed.variables });
      setActivateOnSave(true);
      setError(null);
      applyThemeVariablesPreview(seed.variables, seed.colorMode, app.state.settings.borderRadius);
    },
  );

  function revertLivePreview(): void {
    applyThemeToDocument(
      app.state.settings.activeThemeId,
      app.state.themes,
      app.state.settings.borderRadius,
      false,
    );
  }

  function handleClose(): void {
    revertLivePreview();
    props.onClose();
  }

  function updateVar(key: keyof ThemeVariables, value: string): void {
    const next = { ...vars(), [key]: value };
    setVars(next);
    applyThemeVariablesPreview(next, colorMode(), app.state.settings.borderRadius);
  }

  function updateMode(nextMode: "light" | "dark"): void {
    setColorMode(nextMode);
    applyThemeVariablesPreview(vars(), nextMode, app.state.settings.borderRadius);
  }

  function handleExportJson(): void {
    const payload = {
      name: name().trim() || "Custom Theme",
      mode: colorMode(),
      variables: vars(),
    };
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (name().trim() || "custom-theme")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    a.href = url;
    a.download = `${slug || "custom-theme"}.theme.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSave(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const seed = props.seed;
    if (!seed) return;

    const cleanName = name().trim();
    if (!cleanName) {
      setError("Theme name is required.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res =
        seed.mode === "edit" && seed.editingId
          ? await api.updateTheme(seed.editingId, {
              name: cleanName,
              mode: colorMode(),
              variables: vars(),
            })
          : await api.createTheme({
              name: cleanName,
              mode: colorMode(),
              variables: vars(),
            });
      props.onSaved(res.theme, res.themes, activateOnSave());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save theme.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={props.open}
      onClose={handleClose}
      title={props.seed?.mode === "edit" ? "Edit custom theme" : "Create custom theme"}
      subtitle="Changes preview live on your dashboard until you save or cancel."
      size="lg"
      headerExtra={
        <button
          type="button"
          class="bb-btn py-1 px-2.5 text-xs"
          onClick={handleExportJson}
        >
          Export JSON
        </button>
      }
    >
      <form onSubmit={(e) => void handleSave(e)} class="flex flex-col gap-4">
        <Show when={error()}>
          {(msg) => (
            <div
              role="alert"
              class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control"
            >
              {msg()}
            </div>
          )}
        </Show>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label class="sm:col-span-2 flex flex-col gap-1">
            <span class="text-xs font-medium text-secondary">Theme name</span>
            <input
              type="text"
              class="bb-input"
              maxlength={60}
              required
              placeholder="Midnight Pine"
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
            />
          </label>

          <div class="flex flex-col gap-1">
            <span class="text-xs font-medium text-secondary">Color scheme</span>
            <div class="grid grid-cols-2 gap-1.5">
              {(["dark", "light"] as const).map((m) => (
                <button
                  type="button"
                  class={[
                    "bb-btn py-2 text-xs capitalize",
                    colorMode() === m ? "border-primary text-primary bg-surface-light" : "",
                  ]}
                  onClick={() => updateMode(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-4">
          <For each={VARIABLE_GROUPS}>
            {(group) => (
              <div class="border border-line bg-canvas rounded-control p-3.5 flex flex-col gap-2.5">
                <span class="text-xs font-semibold text-main">{group.title}</span>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <For each={group.fields}>
                    {(field) => (
                      <div class="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label={`${field.label} color picker`}
                          class="h-8 w-10 shrink-0 border border-line bg-surface rounded-control cursor-pointer"
                          value={toHexPickerValue(vars()[field.key])}
                          onInput={(e) => updateVar(field.key, e.currentTarget.value)}
                        />
                        <div class="min-w-0 flex-1 flex flex-col gap-0.5">
                          <span class="text-[11px] text-secondary truncate">{field.label}</span>
                          <input
                            type="text"
                            class="bb-input py-1 px-2 font-mono-bb text-[11px]"
                            value={vars()[field.key]}
                            onInput={(e) => updateVar(field.key, e.currentTarget.value)}
                          />
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            )}
          </For>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
            <input
              type="checkbox"
              checked={activateOnSave()}
              onChange={(e) => setActivateOnSave(e.currentTarget.checked)}
            />
            <span>Apply this theme immediately after saving</span>
          </label>

          <div class="flex items-center gap-2">
            <button type="button" class="bb-btn" onClick={handleClose}>
              Cancel
            </button>
            <button type="submit" disabled={saving()} class="bb-btn-primary">
              {saving() ? "Saving..." : "Save theme"}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};
