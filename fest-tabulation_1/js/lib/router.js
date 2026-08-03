// Hash-based routing. No server rewrite rules needed, which is what lets
// the same folder work on Netlify, GitHub Pages, or a local file server.
const routes = [];
let notFound = null;
let cleanup = null;

export function route(pattern, handler) { routes.push({ pattern, handler }); }
export function setNotFound(fn) { notFound = fn; }

export function navigate(path) {
  if (location.hash === "#" + path) render();
  else location.hash = path;
}

export function currentPath() {
  const raw = location.hash.replace(/^#/, "") || "/";
  return raw.split("?")[0];
}

export function queryParams() {
  const raw = location.hash.replace(/^#/, "");
  const q = raw.split("?")[1] || "";
  return Object.fromEntries(new URLSearchParams(q));
}

function match(pattern, path) {
  const p = pattern.split("/").filter(Boolean);
  const c = path.split("/").filter(Boolean);
  if (p.length !== c.length) return null;
  const params = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(":")) params[p[i].slice(1)] = decodeURIComponent(c[i]);
    else if (p[i] !== c[i]) return null;
  }
  return params;
}

export async function render() {
  // Every page returns an optional teardown function. Calling it before the
  // next render is what stops Firestore listeners leaking between pages —
  // which on the free tier is a cost bug, not just a memory one.
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }

  const path = currentPath();
  const root = document.getElementById("app");
  for (const r of routes) {
    const params = match(r.pattern, path);
    if (params) {
      root.innerHTML = "";
      cleanup = (await r.handler(root, params, queryParams())) || null;
      window.scrollTo(0, 0);
      return;
    }
  }
  if (notFound) { root.innerHTML = ""; await notFound(root); }
}

export function startRouter() {
  window.addEventListener("hashchange", render);
  render();
}
