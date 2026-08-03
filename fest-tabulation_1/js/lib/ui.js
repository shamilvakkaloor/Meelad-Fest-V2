// DOM construction helpers. Small surface, used by every page.

/**
 * el("div.card", { onclick }, [children])
 * Tag string supports #id and .class shorthand.
 */
export function el(tag, attrs = {}, children = []) {
  const [name, ...rest] = tag.split(/(?=[.#])/);
  const node = document.createElement(name || "div");
  for (const token of rest) {
    if (token[0] === ".") node.classList.add(token.slice(1));
    else if (token[0] === "#") node.id = token.slice(1);
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className += " " + v;
    else if (k === "html") node.innerHTML = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (k === "value") node.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected") node[k] = !!v;
    else node.setAttribute(k, v);
  }
  append(node, children);
  return node;
}

export function append(parent, children) {
  const list = Array.isArray(children) ? children : [children];
  for (const c of list.flat()) {
    if (c === null || c === undefined || c === false) continue;
    parent.appendChild(typeof c === "string" || typeof c === "number"
      ? document.createTextNode(String(c)) : c);
  }
  return parent;
}

export function clear(node) { node.innerHTML = ""; return node; }

export function field(labelText, input, hint) {
  return el("label.field", {}, [el("span", { text: labelText }), input, hint ? el("div.hint", { text: hint }) : null]);
}

export function input(attrs = {}) { return el("input", { type: "text", ...attrs }); }

export function select(options, attrs = {}) {
  const s = el("select", attrs);
  for (const o of options) {
    const opt = el("option", { value: o.value, text: o.label });
    if (o.value === attrs.value) opt.selected = true;
    s.appendChild(opt);
  }
  if (attrs.value !== undefined) s.value = attrs.value;
  return s;
}

export function checkbox(labelText, checked, onchange) {
  const box = el("input", { type: "checkbox", checked, onchange: e => onchange(e.target.checked) });
  return el("label.inline", { style: "margin-bottom:.6rem" }, [box, el("span", { text: labelText })]);
}

export function button(text, attrs = {}) { return el("button", { type: "button", text, ...attrs }); }

/**
 * table([{key,label,render?,num?}], rows)
 * Adds data-label attributes so the CSS can restack it as cards on mobile.
 */
export function table(columns, rows, opts = {}) {
  const thead = el("thead", {}, el("tr", {}, columns.map(c =>
    el(c.num ? "th.num" : "th", { text: c.label }))));
  const tbody = el("tbody", {}, rows.map(r =>
    el("tr", { class: opts.rowClass ? opts.rowClass(r) : "" }, columns.map(c => {
      const cell = el(c.num ? "td.num" : "td", { "data-label": c.label });
      const v = c.render ? c.render(r) : r[c.key];
      append(cell, v === null || v === undefined ? "" : v);
      return cell;
    }))));
  return el("div.table-wrap", {}, el("table.responsive", {}, [thead, tbody]));
}

export function empty(title, detail) {
  return el("div.empty", {}, [el("strong", { text: title }), detail ? el("div", { text: detail }) : null]);
}

/** Inline loading row — shown while a page fetches, so nothing looks frozen. */
export function loading(text = "Loading…") {
  return el("div.loading", {}, [el("span.spinner"), el("span", { text })]);
}

/**
 * Run an async task with the page visibly busy and pointer events blocked,
 * so a slow save cannot be clicked twice and never looks like a freeze.
 */
export async function withBusy(node, text, fn) {
  const overlay = el("div.busy-overlay", {}, loading(text));
  node.appendChild(overlay);
  node.classList.add("is-busy");
  try { return await fn(); }
  finally { overlay.remove(); node.classList.remove("is-busy"); }
}

export function notice(kind, text) { return el(`div.notice.notice-${kind}`, { text }); }

export function badge(text, kind = "") { return el("span.badge" + (kind ? "." + kind : ""), { text }); }

export function card(children, headTitle, headActions) {
  const parts = [];
  if (headTitle) {
    parts.push(el("div.card-head", {}, [
      el("h3", { text: headTitle }), el("div.spacer"),
      ...(headActions ? [headActions].flat() : [])
    ]));
  }
  return el("div.card", {}, [...parts, children]);
}

export function toast(message, isError = false) {
  const root = document.getElementById("toast-root");
  const t = el("div.toast" + (isError ? ".err" : ""), { text: message });
  root.appendChild(t);
  setTimeout(() => t.remove(), isError ? 5200 : 2800);
}

/** Modal returning a promise that resolves with whatever close() is given. */
export function modal({ title, body, actions, onClose }) {
  const root = document.getElementById("modal-root");
  let resolveFn;
  const promise = new Promise(res => { resolveFn = res; });

  let closed = false;
  const close = value => {
    if (closed) return;          // idempotent: a handler may call close() itself
    closed = true;
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
    onClose?.(value);
    resolveFn(value);
  };
  const onKey = e => { if (e.key === "Escape" && !busy) close(undefined); };

  let busy = false;
  const buttons = [];
  const setBusy = (on, activeBtn, label) => {
    busy = on;
    buttons.forEach(b => { b.disabled = on; });
    if (activeBtn) activeBtn.textContent = on ? (label || "Working…") : activeBtn.dataset.label;
  };

  const actionButtons = (actions || []).map(a => {
    const btn = button(a.label, { class: a.kind ? "btn-" + a.kind : "" });
    btn.dataset.label = a.label;
    btn.addEventListener("click", async () => {
      // Guard against a second click while the first is still saving. This is
      // what stops an impatient double-click creating two records.
      if (busy) return;

      // No handler means it is a plain dismiss button (Cancel / Close).
      if (!a.onClick) { close(undefined); return; }

      setBusy(true, btn, a.busyLabel);
      try {
        const v = await a.onClick(close);
        // A handler returns false to signal "validation failed, stay open".
        // closes:false means the handler closes itself when it is ready.
        if (v === false || a.closes === false) return;
        close(v);
      } finally {
        setBusy(false, btn);
      }
    });
    buttons.push(btn);
    return btn;
  });

  const box = el("div.modal", { role: "dialog", "aria-modal": "true" }, [
    el("h3", { text: title }),
    body,
    el("div.modal-actions", {}, actionButtons)
  ]);
  const backdrop = el("div.modal-backdrop", {
    onclick: e => { if (e.target === backdrop && !busy) close(undefined); }
  }, box);

  root.appendChild(backdrop);
  document.addEventListener("keydown", onKey);
  box.querySelector("input, select, textarea, button")?.focus();
  return { promise, close };
}

export function confirmDialog(title, message, confirmLabel = "Confirm") {
  return modal({
    title,
    body: el("p", { text: message }),
    actions: [
      { label: "Cancel" },
      { label: confirmLabel, kind: "danger", onClick: () => true }
    ]
  }).promise.then(v => v === true);
}

/** Wrap an async handler so failures surface as a toast, never a silent stall. */
export function guard(fn) {
  return async (...args) => {
    try { return await fn(...args); }
    catch (err) {
      console.error(err);
      toast(friendlyError(err), true);
    }
  };
}

export function friendlyError(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-credential": "Wrong password, or that account no longer exists.",
    "auth/wrong-password":     "Wrong password.",
    "auth/user-not-found":     "That account no longer exists.",
    "auth/too-many-requests":  "Too many attempts. Wait a minute and try again.",
    "auth/weak-password":      "Password must be at least 6 characters.",
    "auth/email-already-in-use": "An account with that name already exists.",
    "permission-denied":       "You do not have permission to do that.",
    "failed-precondition":     "The database needs an index for this query. See SETUP.md, step 7."
  };
  return map[code] || err?.message || "Something went wrong.";
}

export function fmtDate(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  if (isNaN(d)) return "";
  return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

export function fmtDateTime(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  if (isNaN(d)) return "";
  return d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** "2026-08-02T14:30" for <input type="datetime-local"> */
export function toLocalInput(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  if (isNaN(d)) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(v) { return v ? new Date(v).getTime() : null; }

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
