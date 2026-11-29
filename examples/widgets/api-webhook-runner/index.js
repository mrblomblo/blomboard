const METHODS = ["GET", "POST", "PUT", "DELETE"];
const MAX_OUTPUT_CHARS = 8000;

export async function mount(container, sdk) {
  const cfg = sdk.config();
  const authStyle = typeof cfg.authStyle === "string" ? cfg.authStyle : "bearer";

  let method = "GET";
  let endpointPath = typeof cfg.defaultPath === "string" ? cfg.defaultPath : "get";
  let bodyDraft = typeof cfg.defaultBody === "string" ? cfg.defaultBody : "{}";
  let running = false;
  let lastStatus = null;
  let lastLatencyMs = null;
  let lastOutput = "Ready. Choose an HTTP method and path, then click Send.";
  let lastTone = "default";
  let presets = [];
  let disposed = false;

  try {
    const saved = await sdk.store.get("presets");
    if (!disposed && Array.isArray(saved)) {
      presets = saved.slice(0, 12);
    }
  } catch (err) {
    console.warn("Could not load webhook presets:", err);
  }

  function resolveRuleId(httpMethod) {
    if (httpMethod === "POST") return "post_json";
    if (httpMethod === "PUT") return "put_json";
    if (httpMethod === "DELETE") return "delete_item";
    if (authStyle === "header") return "get_header";
    if (authStyle === "query") return "get_query";
    return "get_bearer";
  }

  async function saveCurrentPreset() {
    if (!sdk.isAdmin()) return;
    const cleanPath = endpointPath.trim().replace(/^\/+/, "");
    const label = `${method} /${cleanPath || ""}`.slice(0, 32);
    const next = [
      { id: crypto.randomUUID().slice(0, 8), label, method, path: cleanPath, body: bodyDraft },
      ...presets.filter((p) => p.label !== label),
    ].slice(0, 12);

    try {
      await sdk.store.set("presets", next);
      presets = next;
      render();
    } catch (err) {
      lastTone = "danger";
      lastOutput = `Failed to save preset: ${err instanceof Error ? err.message : String(err)}`;
      render();
    }
  }

  async function deletePreset(id) {
    if (!sdk.isAdmin()) return;
    const next = presets.filter((p) => p.id !== id);
    try {
      await sdk.store.set("presets", next);
      presets = next;
      render();
    } catch (err) {
      console.warn("Failed to remove preset:", err);
    }
  }

  async function fireRequest() {
    if (running || disposed) return;
    running = true;
    lastStatus = null;
    lastLatencyMs = null;
    lastOutput = `Sending ${method} request via proxy rule '${resolveRuleId(method)}'...`;
    lastTone = "info";
    render();

    const started = performance.now();
    try {
      const ruleId = resolveRuleId(method);
      const options = {
        method,
        pathSuffix: endpointPath.trim().replace(/^\/+/, ""),
      };

      if (method === "POST" || method === "PUT") {
        const trimmed = bodyDraft.trim();
        if (trimmed) {
          try {
            options.body = JSON.parse(trimmed);
          } catch {
            // Allow sending raw string payload if not valid JSON
            options.body = trimmed;
          }
        }
      }

      const res = await sdk.proxyFetch(ruleId, options);
      const elapsed = Math.round(performance.now() - started);
      const rawText = await res.text();
      if (disposed) return;

      lastStatus = res.status;
      lastLatencyMs = elapsed;
      lastTone = res.ok ? "success" : res.status >= 500 ? "danger" : "warning";

      let formatted = rawText;
      try {
        formatted = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        // Keep raw plain text / HTML safely rendered via textContent
      }

      if (formatted.length > MAX_OUTPUT_CHARS) {
        formatted = `${formatted.slice(0, MAX_OUTPUT_CHARS)}\n... [truncated ${formatted.length - MAX_OUTPUT_CHARS} chars]`;
      }
      lastOutput = formatted || "(empty response body)";
    } catch (err) {
      if (disposed) return;
      lastLatencyMs = Math.round(performance.now() - started);
      lastTone = "danger";
      lastOutput = err instanceof Error ? err.message : String(err);
    } finally {
      if (!disposed) {
        running = false;
        render();
      }
    }
  }

  function render() {
    if (disposed) return;
    const root = document.createElement("div");
    root.className = "awr-root";

    // Method + Path + Send row
    const topRow = document.createElement("div");
    topRow.className = "awr-row";

    const methodGroup = document.createElement("div");
    methodGroup.className = "awr-method-group";
    for (const m of METHODS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = method === m ? "awr-method-btn is-active" : "awr-method-btn";
      btn.textContent = m;
      btn.onclick = () => {
        method = m;
        render();
      };
      methodGroup.appendChild(btn);
    }
    topRow.appendChild(methodGroup);

    const pathInput = document.createElement("input");
    pathInput.type = "text";
    pathInput.className = "awr-input";
    pathInput.placeholder = "relative/path";
    pathInput.value = endpointPath;
    pathInput.oninput = (e) => {
      endpointPath = e.currentTarget.value;
    };
    pathInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void fireRequest();
      }
    };
    topRow.appendChild(pathInput);

    const sendBtn = document.createElement("button");
    sendBtn.type = "button";
    sendBtn.className = "awr-btn is-primary";
    sendBtn.disabled = running;
    sendBtn.textContent = running ? "Sending..." : "Send";
    sendBtn.onclick = () => void fireRequest();
    topRow.appendChild(sendBtn);

    if (sdk.isAdmin()) {
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "awr-btn";
      saveBtn.textContent = "Save";
      saveBtn.title = "Save request as quick preset in KV storage";
      saveBtn.onclick = () => void saveCurrentPreset();
      topRow.appendChild(saveBtn);
    }

    root.appendChild(topRow);

    if (method === "POST" || method === "PUT") {
      const bodyArea = document.createElement("textarea");
      bodyArea.className = "awr-textarea";
      bodyArea.spellcheck = false;
      bodyArea.placeholder = '{"key": "value"}';
      bodyArea.value = bodyDraft;
      bodyArea.oninput = (e) => {
        bodyDraft = e.currentTarget.value;
      };
      root.appendChild(bodyArea);
    }

    if (presets.length > 0) {
      const presetRow = document.createElement("div");
      presetRow.className = "awr-presets";
      for (const preset of presets) {
        const chip = document.createElement("span");
        chip.className = "awr-preset-chip";
        const runBtn = document.createElement("button");
        runBtn.type = "button";
        runBtn.textContent = preset.label;
        runBtn.onclick = () => {
          method = METHODS.includes(preset.method) ? preset.method : "GET";
          endpointPath = preset.path || "";
          bodyDraft = preset.body || "";
          render();
          void fireRequest();
        };
        chip.appendChild(runBtn);

        if (sdk.isAdmin()) {
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.textContent = "x";
          delBtn.title = "Remove preset";
          delBtn.onclick = () => void deletePreset(preset.id);
          chip.appendChild(delBtn);
        }
        presetRow.appendChild(chip);
      }
      root.appendChild(presetRow);
    }

    const statusRow = document.createElement("div");
    statusRow.className = "awr-status-row";
    const statusLeft = document.createElement("span");
    statusLeft.textContent = `Rule: ${resolveRuleId(method)}`;
    statusRow.appendChild(statusLeft);

    if (lastStatus !== null || lastLatencyMs !== null) {
      const badgeText =
        lastStatus !== null
          ? `HTTP ${lastStatus}${lastLatencyMs !== null ? ` (${lastLatencyMs}ms)` : ""}`
          : `${lastLatencyMs}ms`;
      statusRow.appendChild(sdk.ui.Badge({ text: badgeText, tone: lastTone }));
    }
    root.appendChild(statusRow);

    const out = document.createElement("pre");
    out.className = "awr-output";
    out.textContent = lastOutput;
    root.appendChild(out);

    container.replaceChildren(
      sdk.ui.WidgetShell({
        title: sdk.title(),
        subtitle: typeof cfg.baseUrl === "string" ? cfg.baseUrl : undefined,
        frameless: sdk.frameless(),
        content: root,
      }),
    );
  }

  render();

  return () => {
    disposed = true;
  };
}
