import { createSignal, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import { useStartpage } from "../../stores/startpageStore";

export const BackupRestoreSection: Component = () => {
  const app = useApp();
  const board = useBoard();
  const startpage = useStartpage();

  const [restoreFile, setRestoreFile] = createSignal<File | null>(null);
  const [confirmRestore, setConfirmRestore] = createSignal(false);
  const [restoring, setRestoring] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);

  async function handleConfirmRestore(): Promise<void> {
    const file = restoreFile();
    if (!file) return;
    setRestoring(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.restoreBackup(file);
      app.setSettingsAndThemes(res.settings, res.themes);
      await Promise.all([board.loadBoard(), startpage.refreshAll()]);
      setRestoreFile(null);
      setConfirmRestore(false);
      setNotice(
        `Backup restored (schema v${res.summary.schemaVersion}, ${res.summary.uploadsRestored} uploads, ${res.summary.widgetFilesRestored} custom widget files).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore backup.");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div class="border-t border-line pt-4 flex flex-col gap-3">
      <div>
        <span class="text-xs font-medium text-secondary block">Full Backup & Restore</span>
        <span class="text-[11px] text-tertiary">
          Creates a WAL-safe SQLite snapshot together with uploaded favicons, audio, wallpapers,
          and custom widget files in a single .zip archive.
        </span>
      </div>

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

      <Show when={notice()}>
        {(msg) => (
          <div
            role="status"
            class="border border-primary border-l-2 bg-canvas px-3 py-2 text-xs text-main rounded-control"
          >
            {msg()}
          </div>
        )}
      </Show>

      <div class="flex flex-wrap items-center gap-2">
        <a
          href="/api/system/backup"
          class="bb-btn-primary py-1.5 px-3.5 text-xs no-underline"
        >
          Download backup (.zip)
        </a>

        <label class="bb-btn py-1.5 px-3 text-xs cursor-pointer">
          Select backup to restore
          <input
            type="file"
            accept=".zip,application/zip"
            class="hidden"
            disabled={restoring()}
            onChange={(e) => {
              const f = e.currentTarget.files?.[0] ?? null;
              e.currentTarget.value = "";
              setRestoreFile(f);
              setConfirmRestore(Boolean(f));
              setError(null);
              setNotice(null);
            }}
          />
        </label>
      </div>

      <Show when={confirmRestore() && restoreFile()}>
        {(file) => (
          <div class="border border-warning bg-canvas rounded-control p-3 flex flex-col gap-2.5 text-xs">
            <p class="text-main font-medium">
              Restore from <span class="font-mono-bb">{file().name}</span>?
            </p>
            <p class="text-secondary text-[11px]">
              This will validate the archive and replace your current database, uploads, and
              installed custom widgets. Consider downloading a fresh backup first.
            </p>
            <div class="flex items-center gap-2">
              <button
                type="button"
                disabled={restoring()}
                class="bb-btn py-1 px-3 text-xs border-danger text-danger"
                onClick={() => void handleConfirmRestore()}
              >
                {restoring() ? "Restoring..." : "Confirm restore"}
              </button>
              <button
                type="button"
                disabled={restoring()}
                class="bb-btn py-1 px-3 text-xs"
                onClick={() => {
                  setRestoreFile(null);
                  setConfirmRestore(false);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
};
