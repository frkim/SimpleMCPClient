const state = {
  endpoint: "",
  bearerToken: "",
  tools: [],
  resources: [],
  prompts: [],
  activeView: "tools",
  page: 1,
  pageSize: 8,
  sortBy: "name",
  sortAscending: true,
  selected: null,
  result: null,
  resultView: "table",
  resultTables: []
};

const elements = Object.fromEntries([
  "connect-form", "endpoint", "token", "connect-button", "connection-state", "notice", "workspace",
  "disconnect-button", "search", "tools-body", "resources-list", "prompts-list", "result-summary",
  "page-label", "previous-page", "next-page", "action-panel", "action-title", "action-description",
  "argument-hints", "arguments-input", "execute-button", "output-panel", "output-status", "output-meta",
  "output-loading", "output-error", "output-views", "copy-button", "copy-status", "result-table",
  "pretty-content", "raw-content", "tools-count", "resources-count", "prompts-count", "empty-tools",
  "empty-resources", "empty-prompts", "detail-dialog", "detail-title", "detail-close", "detail-fields",
  "detail-json-panel", "detail-json", "view-jwt", "result-jwts", "jwt-dialog", "jwt-close",
  "jwt-error", "jwt-tabs", "jwt-decoded", "jwt-pretty", "jwt-raw", "jwt-json", "jwt-token"
].map(id => [id, document.getElementById(id)]));

const themePreference = localStorage.getItem("theme");
if (themePreference === "dark" || (!themePreference && matchMedia("(prefers-color-scheme: dark)").matches)) {
  document.documentElement.dataset.theme = "dark";
}

document.getElementById("theme-toggle").addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("theme", dark ? "dark" : "light");
});

elements["connect-form"].addEventListener("submit", async event => {
  event.preventDefault();
  state.endpoint = elements.endpoint.value.trim();
  state.bearerToken = elements.token.value;
  setBusy(elements["connect-button"], true, "Connecting…");
  setConnectionState("connecting", "CONNECTING");
  setNotice("Connecting and discovering server capabilities…");
  try {
    const [tools, resources, prompts] = await Promise.all([
      api("/api/tools"),
      api("/api/resources"),
      api("/api/prompts")
    ]);
    state.tools = tools;
    state.resources = resources;
    state.prompts = prompts;
    state.page = 1;
    setConnectionState("connected", "CONNECTED");
    elements.workspace.classList.remove("hidden");
    setCount("tools-count", tools.length);
    setCount("resources-count", resources.length);
    setCount("prompts-count", prompts.length);
    setNotice(`${tools.length} tools, ${resources.length} resources, and ${prompts.length} prompts discovered.`, "success");
    render();
    requestAnimationFrame(() => moveIndicator(document.querySelector(".tab-bar")));
    elements.workspace.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    setConnectionState("", "NOT CONNECTED");
    setNotice(error.message, "error");
  } finally {
    setBusy(elements["connect-button"], false, "Connect");
  }
});

elements["disconnect-button"].addEventListener("click", () => {
  Object.assign(state, { endpoint: "", bearerToken: "", tools: [], resources: [], prompts: [], selected: null, result: null });
  elements.endpoint.value = "";
  elements.token.value = "";
  clearResultJwts();
  clearJwt();
  setConnectionState("", "NOT CONNECTED");
  elements.workspace.classList.add("hidden");
  elements["action-panel"].classList.add("hidden");
  setNotice("Disconnected. Credentials have been cleared.");
});

document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
  state.activeView = tab.dataset.view;
  state.page = 1;
  activateTab(tab);
  document.querySelectorAll(".view-panel").forEach(panel => panel.classList.add("hidden"));
  document.getElementById(`${state.activeView}-view`).classList.remove("hidden");
  render();
}));

elements.search.addEventListener("input", () => {
  state.page = 1;
  render();
});

document.addEventListener("keydown", event => {
  const target = event.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (event.key === "/" && !typing && !elements.workspace.classList.contains("hidden")) {
    event.preventDefault();
    elements.search.focus();
  }
});

document.querySelectorAll(".sort-button").forEach(button => button.addEventListener("click", () => {
  if (state.sortBy === button.dataset.sort) {
    state.sortAscending = !state.sortAscending;
  } else {
    state.sortBy = button.dataset.sort;
    state.sortAscending = true;
  }
  render();
}));

elements["previous-page"].addEventListener("click", () => {
  state.page = Math.max(1, state.page - 1);
  render();
});
elements["next-page"].addEventListener("click", () => {
  state.page++;
  render();
});
elements["execute-button"].addEventListener("click", runSelected);
elements["arguments-input"].addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    runSelected();
  }
});

document.querySelectorAll("[data-result-view]").forEach(button => button.addEventListener("click", () => {
  state.resultView = button.dataset.resultView;
  activateTab(button);
  for (const view of ["table", "pretty", "raw"]) {
    document.getElementById(`result-${view}`).classList.toggle("hidden", view !== state.resultView);
  }
}));

document.querySelectorAll("[data-detail-view]").forEach(button => button.addEventListener("click", () => {
  activateTab(button);
  const fields = button.dataset.detailView === "fields";
  elements["detail-fields"].classList.toggle("hidden", !fields);
  elements["detail-json-panel"].classList.toggle("hidden", fields);
}));

elements["view-jwt"].addEventListener("click", () => openJwt(elements.token.value));
elements["jwt-close"].addEventListener("click", () => elements["jwt-dialog"].close());
elements["jwt-dialog"].addEventListener("click", event => {
  if (event.target === elements["jwt-dialog"]) elements["jwt-dialog"].close();
});
elements["jwt-dialog"].addEventListener("close", clearJwt);
document.querySelectorAll("[data-jwt-view]").forEach(button => button.addEventListener("click", () => {
  activateTab(button);
  for (const view of ["decoded", "pretty", "raw"]) {
    elements[`jwt-${view}`].classList.toggle("hidden", view !== button.dataset.jwtView);
  }
}));

document.querySelectorAll("[role=tablist]").forEach(list => list.addEventListener("keydown", event => {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  const tabs = [...list.querySelectorAll("[role=tab]")];
  const index = tabs.indexOf(document.activeElement);
  if (index < 0) return;
  const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
  next.focus();
  next.click();
}));

elements["copy-button"].addEventListener("click", async () => {
  if (state.result === undefined || state.result === null) return;
  try {
    await navigator.clipboard.writeText(JSON.stringify(prettyResult(state.result), null, 2));
    flashCopyStatus("Formatted JSON copied.");
  } catch {
    flashCopyStatus("Clipboard unavailable.");
  }
});

elements["detail-close"].addEventListener("click", closeDetail);
elements["detail-dialog"].addEventListener("click", event => {
  if (event.target === elements["detail-dialog"]) closeDetail();
});
elements["detail-dialog"].addEventListener("cancel", event => {
  event.preventDefault();
  closeDetail();
});

window.addEventListener("resize", () => document.querySelectorAll("[role=tablist]").forEach(moveIndicator));
requestAnimationFrame(() => document.querySelectorAll("[role=tablist]").forEach(moveIndicator));

async function api(path, body = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      endpoint: state.endpoint,
      bearerToken: state.bearerToken || null,
      name: body.name ?? null,
      arguments: body.arguments ?? null,
      uri: body.uri ?? null
    })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const suffix = payload.correlationId ? ` (Reference: ${payload.correlationId})` : "";
    throw new Error(`${payload.error || "The request failed."}${suffix}`);
  }
  return payload;
}

function render() {
  const collection = state[state.activeView];
  const query = elements.search.value.trim().toLocaleLowerCase();
  const filtered = collection.filter(item => JSON.stringify(item).toLocaleLowerCase().includes(query));
  const sorted = state.activeView === "tools"
    ? [...filtered].sort((a, b) => String(a[state.sortBy] || "").localeCompare(String(b[state.sortBy] || "")) * (state.sortAscending ? 1 : -1))
    : filtered;
  const pageCount = Math.max(1, Math.ceil(sorted.length / state.pageSize));
  state.page = Math.min(state.page, pageCount);
  const pageItems = sorted.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
  elements["result-summary"].textContent = `${filtered.length} ${state.activeView}`;
  elements["page-label"].textContent = `Page ${state.page} of ${pageCount}`;
  elements["previous-page"].disabled = state.page <= 1;
  elements["next-page"].disabled = state.page >= pageCount;
  elements["empty-tools"].classList.toggle("hidden", state.activeView !== "tools" || pageItems.length !== 0);
  elements["empty-resources"].classList.toggle("hidden", state.activeView !== "resources" || pageItems.length !== 0);
  elements["empty-prompts"].classList.toggle("hidden", state.activeView !== "prompts" || pageItems.length !== 0);
  document.querySelectorAll(".sort-button").forEach(button => {
    const active = button.dataset.sort === state.sortBy;
    button.parentElement.setAttribute("aria-sort", active ? (state.sortAscending ? "ascending" : "descending") : "none");
    button.lastElementChild.textContent = active ? (state.sortAscending ? "↑" : "↓") : "↕";
  });

  if (state.activeView === "tools") {
    renderTools(pageItems);
  } else if (state.activeView === "resources") {
    renderItems(pageItems, elements["resources-list"], "▤", "resource");
  } else {
    renderItems(pageItems, elements["prompts-list"], "✳", "prompt");
  }
}

function renderTools(tools) {
  elements["tools-body"].replaceChildren();
  tools.forEach((tool, index) => {
    const row = document.createElement("tr");
    stagger(row, index);
    const nameCell = document.createElement("td");
    const name = document.createElement("span");
    name.className = "tool-name";
    name.textContent = tool.name || "Unnamed tool";
    nameCell.append(name);

    const descriptionCell = document.createElement("td");
    descriptionCell.className = "tool-description";
    descriptionCell.textContent = tool.description || "No description provided.";

    const actionCell = document.createElement("td");
    const button = document.createElement("button");
    button.className = "small-button";
    button.type = "button";
    button.textContent = "Use tool";
    button.addEventListener("click", () => selectCapability("tool", tool));
    actionCell.append(button);
    row.append(nameCell, descriptionCell, actionCell);
    elements["tools-body"].append(row);
  });
}

function renderItems(items, container, symbol, kind) {
  container.replaceChildren();
  items.forEach((item, index) => {
    const card = document.createElement("article");
    card.className = "item-card";
    stagger(card, index);
    const icon = document.createElement("span");
    icon.className = "item-symbol";
    icon.textContent = symbol;
    const copy = document.createElement("div");
    copy.className = "item-copy";
    const title = document.createElement("strong");
    title.textContent = item.name || item.uri || "Unnamed";
    const description = document.createElement("p");
    description.textContent = item.description || item.uri || "No description provided.";
    copy.append(title, description);
    const button = document.createElement("button");
    button.className = "small-button";
    button.type = "button";
    button.textContent = kind === "resource" ? "Read" : "Use prompt";
    button.addEventListener("click", () => selectCapability(kind, item));
    card.append(icon, copy, button);
    container.append(card);
  });
}

function selectCapability(kind, item) {
  clearResultJwts();
  state.selected = { kind, item };
  elements["action-title"].textContent = kind === "tool" ? `Run ${item.name}` : kind === "resource" ? `Read ${item.name || item.uri}` : `Get ${item.name}`;
  elements["action-description"].textContent = item.description || "Provide any required JSON arguments below.";
  const parameters = describeArguments(kind, item);
  renderArgumentHints(parameters);
  elements["arguments-input"].value = kind === "resource" ? "{}" : argumentTemplate(parameters);
  elements["arguments-input"].disabled = kind === "resource";
  setBusy(elements["execute-button"], false, executeLabel());
  elements["output-panel"].classList.add("hidden");
  const panel = elements["action-panel"];
  panel.classList.remove("hidden", "flash");
  void panel.offsetWidth;
  panel.classList.add("flash");
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  if (kind !== "resource") elements["arguments-input"].focus({ preventScroll: true });
}

function describeArguments(kind, item) {
  if (kind === "tool") {
    const schema = isRecord(item.inputSchema) ? item.inputSchema : {};
    const required = Array.isArray(schema.required) ? schema.required : [];
    const properties = isRecord(schema.properties) ? schema.properties : {};
    return Object.entries(properties).map(([name, definition]) => {
      const schema = isRecord(definition) ? definition : {};
      const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter(type => typeof type === "string");
      return {
        name,
        type: types.join(" | "),
        primaryType: types.find(type => type !== "null") ?? "",
        required: required.includes(name),
        hasDefault: "default" in schema,
        defaultValue: schema.default,
        description: typeof schema.description === "string" ? schema.description : ""
      };
    });
  }
  if (kind === "prompt" && Array.isArray(item.arguments)) {
    return item.arguments.filter(isRecord).map(argument => ({
      name: String(argument.name),
      type: "string",
      primaryType: "string",
      required: argument.required === true,
      hasDefault: false,
      description: typeof argument.description === "string" ? argument.description : ""
    }));
  }
  return [];
}

function argumentTemplate(parameters) {
  const placeholders = { string: "", number: 0, integer: 0, boolean: false, array: [], object: {} };
  const template = {};
  for (const parameter of parameters) {
    if (parameter.hasDefault && parameter.defaultValue !== null) {
      template[parameter.name] = parameter.defaultValue;
    } else if (parameter.required) {
      template[parameter.name] = placeholders[parameter.primaryType] ?? "";
    }
  }
  return JSON.stringify(template, null, 2);
}

function renderArgumentHints(parameters) {
  elements["argument-hints"].replaceChildren(...parameters.map(parameter => {
    const hint = document.createElement("li");
    hint.className = parameter.required ? "required" : "";
    hint.textContent = parameter.name;
    if (parameter.description) hint.title = parameter.description;
    if (parameter.type) {
      const type = document.createElement("small");
      type.textContent = parameter.type;
      hint.append(type);
    }
    return hint;
  }));
}

function executeLabel() {
  const kind = state.selected?.kind;
  return kind === "resource" ? "Read resource" : kind === "prompt" ? "Get prompt" : "Run";
}

async function runSelected() {
  if (!state.selected || elements["execute-button"].disabled) return;
  let args;
  try {
    args = JSON.parse(elements["arguments-input"].value || "{}");
    if (args === null || Array.isArray(args) || typeof args !== "object") {
      throw new Error("Arguments must be a JSON object.");
    }
  } catch (error) {
    showError(error instanceof SyntaxError ? `Invalid JSON: ${error.message}` : error.message, "INVALID INPUT");
    return;
  }

  setBusy(elements["execute-button"], true, "Working…");
  showLoading();
  const started = performance.now();
  try {
    const { kind, item } = state.selected;
    const result = kind === "tool"
      ? await api("/api/tools/call", { name: item.name, arguments: args })
      : kind === "resource"
        ? await api("/api/resources/read", { uri: item.uri })
        : await api("/api/prompts/get", { name: item.name, arguments: args });
    showResult(result, performance.now() - started);
  } catch (error) {
    showError(error.message, "FAILED", performance.now() - started);
  } finally {
    setBusy(elements["execute-button"], false, executeLabel());
  }
}

function showLoading() {
  state.result = null;
  clearResultJwts();
  elements["output-panel"].classList.remove("hidden");
  elements["output-loading"].classList.remove("hidden");
  elements["output-error"].classList.add("hidden");
  elements["output-views"].classList.add("hidden");
  elements["copy-button"].disabled = true;
  setStatus("pending", "RUNNING");
  elements["output-meta"].textContent = "";
  elements["copy-status"].textContent = "";
}

function showError(message, label, duration) {
  state.result = null;
  clearResultJwts();
  elements["output-panel"].classList.remove("hidden");
  elements["output-loading"].classList.add("hidden");
  elements["output-views"].classList.add("hidden");
  elements["output-error"].classList.remove("hidden");
  elements["output-error"].textContent = message;
  elements["copy-button"].disabled = true;
  setStatus("error", label);
  elements["output-meta"].textContent = duration === undefined ? "" : formatDuration(duration);
}

function showResult(result, duration) {
  state.result = result;
  elements["output-panel"].classList.remove("hidden");
  elements["output-loading"].classList.add("hidden");
  elements["output-error"].classList.add("hidden");
  elements["output-views"].classList.remove("hidden");
  elements["copy-button"].disabled = false;
  const toolError = isRecord(result) && result.isError === true;
  setStatus(toolError ? "warn" : "ok", toolError ? "TOOL ERROR" : "SUCCESS");
  elements["output-meta"].textContent = formatDuration(duration);
  renderResultJwts(result);

  state.resultTables = resultTables(result);
  renderResultTables(state.resultTables);
  renderJson(elements["pretty-content"], prettyResult(result));
  elements["raw-content"].textContent = JSON.stringify(result, null, 2);
  for (const view of ["table", "pretty", "raw"]) {
    document.getElementById(`result-${view}`).classList.toggle("hidden", view !== state.resultView);
  }
  requestAnimationFrame(() => moveIndicator(elements["output-views"].querySelector("[role=tablist]")));
}

function renderResultTables(tables) {
  const container = elements["result-table"];
  container.replaceChildren();
  if (tables.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "This response has no content to tabulate. Use the Pretty or Raw view.";
    container.append(empty);
    return;
  }

  tables.forEach((rows, tableIndex) => {
    const block = document.createElement("section");
    block.className = "result-block";
    const allColumns = [...new Set(rows.flatMap(row => Object.keys(row)))];
    const columns = allColumns.slice(0, 6);

    const caption = document.createElement("div");
    caption.className = "result-caption";
    const title = document.createElement("b");
    title.textContent = tables.length > 1 ? `Block ${tableIndex + 1}` : "Results";
    caption.append(title, `${rows.length} ${rows.length === 1 ? "row" : "rows"} · ${allColumns.length} ${allColumns.length === 1 ? "field" : "fields"}`);

    const wrap = document.createElement("div");
    wrap.className = "result-table-wrap";
    const table = document.createElement("table");
    table.className = "data-table";
    table.setAttribute("aria-label", `Results ${tableIndex + 1}`);
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const column of [...columns, ""]) {
      const th = document.createElement("th");
      th.scope = "col";
      if (column) {
        th.textContent = column;
      } else {
        const label = document.createElement("span");
        label.className = "sr-only";
        label.textContent = "Details";
        th.append(label);
      }
      headRow.append(th);
    }
    head.append(headRow);

    const body = document.createElement("tbody");
    rows.forEach((row, rowIndex) => {
      const tr = document.createElement("tr");
      tr.tabIndex = 0;
      stagger(tr, rowIndex);
      const open = () => openDetail(row, tables.length > 1 ? `Block ${tableIndex + 1} · Row ${rowIndex + 1}` : `Row ${rowIndex + 1}`);
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", event => {
        if (event.key === "Enter" && event.target === tr) open();
      });
      for (const column of columns) {
        const td = document.createElement("td");
        const value = document.createElement("span");
        value.className = `cell-value v-${valueType(row[column])}`;
        value.textContent = column in row ? displayValue(row[column], false) : "";
        td.append(value);
        tr.append(td);
      }
      const actionCell = document.createElement("td");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "small-button";
      button.textContent = "View";
      button.setAttribute("aria-label", `View row ${rowIndex + 1} details`);
      button.addEventListener("click", event => {
        event.stopPropagation();
        open();
      });
      actionCell.append(button);
      tr.append(actionCell);
      body.append(tr);
    });

    table.append(head, body);
    wrap.append(table);
    block.append(caption, wrap);
    if (allColumns.length > columns.length) {
      const more = document.createElement("div");
      more.className = "more-columns";
      more.textContent = `${allColumns.length - columns.length} more field(s) available in row details.`;
      block.append(more);
    }
    container.append(block);
  });
}

function openDetail(row, title) {
  const dialog = elements["detail-dialog"];
  elements["detail-title"].textContent = title;
  elements["detail-fields"].replaceChildren(...Object.entries(row).map(([key, value], index) => createField(key, value, index)));
  renderJson(elements["detail-json"], row);
  const fieldsTab = dialog.querySelector("[data-detail-view=fields]");
  fieldsTab.click();
  dialog.classList.remove("closing");
  dialog.showModal();
  requestAnimationFrame(() => moveIndicator(fieldsTab.parentElement));
}

function createField(key, value, index) {
  const field = document.createElement("label");
  field.className = "field";
  stagger(field, index, false);
  const label = document.createElement("span");
  label.className = "field-label";
  label.append(key);
  const type = document.createElement("span");
  type.className = "field-type";
  type.textContent = valueType(value);
  label.append(type);
  const text = displayValue(value, true);
  const multiline = text.includes("\n") || text.length > 80;
  const input = document.createElement(multiline ? "textarea" : "input");
  input.className = "field-input";
  input.readOnly = true;
  input.spellcheck = false;
  input.value = text;
  if (multiline) input.rows = Math.min(12, Math.max(3, text.split("\n").length));
  field.append(label, input);
  return field;
}

function openJwt(token) {
  clearJwt();
  try {
    const decoded = jwt.decode(token);
    for (const [title, value] of [["Header", decoded.header], ["Payload", decoded.payload]]) {
      const section = document.createElement("section");
      const heading = document.createElement("h4");
      heading.textContent = title;
      const fields = document.createElement("div");
      fields.className = "field-grid";
      fields.replaceChildren(...Object.entries(value).map(([key, claim], index) => createField(key, claim, index)));
      if (!fields.childElementCount) fields.textContent = "No fields.";
      section.append(heading, fields);
      elements["jwt-decoded"].append(section);
    }
    renderJson(elements["jwt-json"], { header: decoded.header, payload: decoded.payload, signature: decoded.signature });
    elements["jwt-token"].value = decoded.raw;
    elements["jwt-tabs"].classList.remove("hidden");
    document.getElementById("jwt-tab-decoded").click();
  } catch (error) {
    elements["jwt-error"].textContent = error.message;
    elements["jwt-error"].classList.remove("hidden");
  }
  elements["jwt-dialog"].showModal();
  requestAnimationFrame(() => moveIndicator(elements["jwt-tabs"]));
}

function clearJwt() {
  elements["jwt-decoded"].replaceChildren();
  elements["jwt-json"].replaceChildren();
  elements["jwt-token"].value = "";
  elements["jwt-error"].textContent = "";
  elements["jwt-error"].classList.add("hidden");
  elements["jwt-tabs"].classList.add("hidden");
  for (const view of ["decoded", "pretty", "raw"]) elements[`jwt-${view}`].classList.add("hidden");
}

function clearResultJwts() {
  elements["result-jwts"].replaceChildren();
  elements["result-jwts"].classList.add("hidden");
}

function renderResultJwts(result) {
  clearResultJwts();
  const tokens = jwt.findTokens(result);
  if (!tokens.length) return;
  elements["result-jwts"].append("Tokens in this response:");
  tokens.forEach((token, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "small-button";
    button.textContent = tokens.length === 1 ? "View JWT" : `View JWT ${index + 1}`;
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => openJwt(token));
    elements["result-jwts"].append(button);
  });
  elements["result-jwts"].classList.remove("hidden");
}

function closeDetail() {
  const dialog = elements["detail-dialog"];
  if (!dialog.open || dialog.classList.contains("closing")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    dialog.close();
    return;
  }
  dialog.classList.add("closing");
  dialog.addEventListener("animationend", () => {
    dialog.classList.remove("closing");
    dialog.close();
  }, { once: true });
}

/** Returns the MCP result with JSON text content blocks expanded into values. */
function prettyResult(result) {
  if (!isRecord(result)) return result;
  const pretty = { ...result };
  if (Array.isArray(result.content)) pretty.content = result.content.map(expandBlock);
  if (Array.isArray(result.contents)) pretty.contents = result.contents.map(expandBlock);
  if (Array.isArray(result.messages)) {
    pretty.messages = result.messages.map(message => isRecord(message) && isRecord(message.content)
      ? { ...message, content: expandBlock(message.content) }
      : message);
  }
  return pretty;
}

function expandBlock(block) {
  if (!isRecord(block) || typeof block.text !== "string") return block;
  const parsed = parseJson(block.text);
  return parsed.ok ? { ...block, text: parsed.value } : block;
}

/** Converts an MCP result into one or more lists of records suitable for a table. */
function resultTables(result) {
  if (Array.isArray(result)) return result.length && result.every(isRecord) ? [result] : [];
  if (!isRecord(result)) return [];

  const blocks = Array.isArray(result.content) ? result.content : Array.isArray(result.contents) ? result.contents : null;
  if (blocks) {
    const tables = [];
    let plain = null;
    for (const block of blocks) {
      const data = blockData(block);
      if (data) {
        tables.push(data);
        plain = null;
      } else if (isRecord(block)) {
        if (!plain) {
          plain = [];
          tables.push(plain);
        }
        plain.push(block);
      }
    }
    return tables;
  }

  if (Array.isArray(result.messages)) {
    const rows = result.messages.filter(isRecord).map(message => {
      const content = message.content;
      if (isRecord(content)) return { role: message.role, ...content };
      if (Array.isArray(content)) return { role: message.role, text: content.map(part => isRecord(part) ? part.text ?? "" : String(part)).join("\n") };
      return { role: message.role, content };
    });
    return rows.length ? [rows] : [];
  }

  return [[result]];
}

function blockData(block) {
  if (!isRecord(block) || typeof block.text !== "string") return null;
  const parsed = parseJson(block.text);
  if (!parsed.ok) return null;
  const items = isRecord(parsed.value) && Array.isArray(parsed.value.items) ? parsed.value.items : parsed.value;
  if (Array.isArray(items)) {
    if (items.length === 0) return null;
    return items.every(isRecord) ? items : items.map(value => ({ value }));
  }
  return isRecord(items) ? [items] : null;
}

function renderJson(target, value) {
  const json = JSON.stringify(value, null, 2) ?? "undefined";
  const pattern = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g;
  const fragment = document.createDocumentFragment();
  let end = 0;
  for (const match of json.matchAll(pattern)) {
    const token = match[0];
    fragment.append(json.slice(end, match.index));
    end = match.index + token.length;
    const span = document.createElement("span");
    span.className = token.startsWith('"')
      ? (/^\s*:/.test(json.slice(end)) ? "j-key" : "j-str")
      : /^[-\d]/.test(token) ? "j-num" : "j-lit";
    span.textContent = token;
    fragment.append(span);
  }
  fragment.append(json.slice(end));
  target.replaceChildren(fragment);
}

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function valueType(value) {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value === "object" ? "object" : typeof value;
}

function displayValue(value, indent) {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, indent ? 2 : undefined) ?? String(value);
}

function formatDuration(milliseconds) {
  return milliseconds < 1000 ? `${Math.round(milliseconds)} ms` : `${(milliseconds / 1000).toFixed(2)} s`;
}

function activateTab(tab) {
  const list = tab.closest("[role=tablist]");
  list.querySelectorAll("[role=tab]").forEach(item => {
    const active = item === tab;
    item.classList.toggle("active", active);
    item.setAttribute("aria-selected", String(active));
    item.tabIndex = active ? 0 : -1;
  });
  moveIndicator(list);
}

function moveIndicator(list) {
  const indicator = list?.querySelector(".tab-indicator, .segment-indicator");
  const active = list?.querySelector("[role=tab].active");
  if (!indicator || !active || active.offsetWidth === 0) return;
  indicator.style.width = `${active.offsetWidth}px`;
  indicator.style.transform = `translateX(${active.offsetLeft}px)`;
}

function stagger(element, index, addClass = true) {
  if (addClass) element.classList.add("stagger");
  element.style.setProperty("--i", String(Math.min(index, 12)));
}

function setStatus(kind, text) {
  const chip = elements["output-status"];
  chip.className = `status-chip ${kind}`;
  chip.textContent = text;
}

let copyTimer;
function flashCopyStatus(text) {
  clearTimeout(copyTimer);
  elements["copy-status"].textContent = text;
  copyTimer = setTimeout(() => { elements["copy-status"].textContent = ""; }, 2200);
}

function setCount(id, value) {
  const element = elements[id];
  element.textContent = value;
  element.classList.remove("bump");
  void element.offsetWidth;
  element.classList.add("bump");
}

function setConnectionState(kind, text) {
  const badge = elements["connection-state"];
  badge.classList.remove("connected", "connecting");
  if (kind) badge.classList.add(kind);
  badge.querySelector(".state-text").textContent = text;
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  button.classList.toggle("busy", busy);
  button.querySelector(".button-label").textContent = label;
}

function setNotice(text, kind = "") {
  const notice = elements.notice;
  notice.className = "notice";
  notice.textContent = "";
  void notice.offsetWidth;
  if (kind) notice.classList.add(kind);
  notice.textContent = text;
}
