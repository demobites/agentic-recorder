// THE EYES (founder 2026-12-01, "the heart and soul of what we're doing"): one reader of what is on screen,
// shared by the dry run (probe.mjs), the exploration (explore.mjs) and the vocabulary harvest (vocab.mjs), so
// the three agree. A trivial brief on a public page failed because the planner could not see behind a click:
// the dialog a plain "New alert" button opens, its comboboxes (`button[role=combobox]` with an aria-label and
// the chosen value as text, options rendered in a portal only while open), a Threshold input with no id, name,
// placeholder or aria-label — only a <label> beside it. The old readers listed links and buttons, skipped any
// control with an empty label and never looked inside a dropdown.
//
// `readScreen` is a page.evaluate-able function (no closure over this module; pass it to page.evaluate with its
// options). It returns the open overlays first (dialogs, alert dialogs, popovers, open panels), each with its
// title and its controls, then the page's own controls. Every control is named the way a person would name it:
// its text, its aria-label, its <label> (by `for`, by `aria-labelledby`, the enclosing label, or the nearest
// preceding label in its field row), its placeholder — and a control with no name at all is still listed, as
// `input (no label) placeholder=… type=…`, never dropped. A combobox prints its name AND its current value.
//
// The Playwright-side helpers below (openOptions, matchOption, selectorByLabel) are the one resolution of a
// `select` step — the probe and the camera share them so what the dry run resolved is what the take clicks.

/** Browser side. `opts.max` caps the items; `opts.rail` keeps/drops the left rail (x < 90). */
export function readScreen(opts) {
  const o = opts || {};
  const MAX = o.max || 120;
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const vis = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") return false;
    return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  const byId = (ids) => clean((ids || "").split(/\s+/).map((id) => document.getElementById(id)?.innerText || document.getElementById(id)?.textContent || "").join(" "));
  const CONTROL = "a[href], button, [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=combobox], [role=listbox] [role=option], [role=option], [role=checkbox], [role=radio], [role=switch], [role=textbox], [role=spinbutton], [role=slider], input, textarea, select, [contenteditable=true]";
  const OVERLAY = "[role=dialog], [role=alertdialog], dialog[open], [data-radix-popper-content-wrapper], [role=menu], [role=listbox], [data-state=open]";

  // The label of a field with no name of its own: label[for], aria-labelledby, the enclosing <label>, or the
  // nearest preceding <label> (or short text) inside its field row (up to four ancestors, a row that holds at most
  // three fields).
  const labelFor = (el) => {
    if (el.id) { const l = document.querySelector(`label[for="${el.id.replace(/"/g, '\\"')}"]`); if (l && clean(l.innerText)) return clean(l.innerText); }
    const lb = el.getAttribute("aria-labelledby"); if (lb && byId(lb)) return byId(lb);
    const enc = el.closest("label"); if (enc) { const t = clean(enc.innerText || enc.textContent); if (t) return t; }
    let p = el.parentElement;
    for (let depth = 0; p && depth < 4; depth++, p = p.parentElement) {
      if (p.querySelectorAll("input, textarea, select, [role=combobox], [role=textbox]").length > 3) break;
      const labels = [...p.querySelectorAll("label, legend, [data-slot=label], [data-slot=form-label]")].filter((l) => l.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !l.contains(el));
      if (labels.length) { const t = clean(labels[labels.length - 1].innerText); if (t && t.length < 60) return t; }
      // Short text sitting right before the field in the same row (a <span> or <p> used as its label).
      const prev = el.previousElementSibling;
      if (depth === 0 && prev && !prev.matches(CONTROL) && !prev.querySelector(CONTROL)) { const t = clean(prev.innerText); if (t && t.length < 40) return t; }
    }
    return "";
  };
  const roleOf = (el) => el.getAttribute("role") || "";
  const isField = (el) => /^(input|textarea|select)$/.test(el.tagName.toLowerCase()) || /^(textbox|combobox|spinbutton|slider|checkbox|radio|switch)$/.test(roleOf(el)) || el.isContentEditable;
  const valueOf = (el) => {
    const tag = el.tagName.toLowerCase();
    const role = roleOf(el);
    if (tag === "select") { const s = el.selectedOptions && el.selectedOptions[0]; return clean(s ? s.textContent : ""); }
    if (tag === "input") {
      if (/^(password|hidden|file)$/.test(el.type)) return "";
      if (/^(checkbox|radio)$/.test(el.type)) return el.checked ? "checked" : "not checked";
      return clean(el.value);
    }
    if (tag === "textarea") return clean(el.value);
    if (/^(checkbox|radio|switch|menuitemcheckbox|menuitemradio)$/.test(role)) { const c = el.getAttribute("aria-checked"); return c === "true" ? "checked" : c === "false" ? "not checked" : ""; }
    if (role === "combobox") return clean(el.getAttribute("aria-valuetext") || (tag !== "input" ? el.innerText : el.value) || "");
    if (/^(spinbutton|slider)$/.test(role)) return clean(el.getAttribute("aria-valuetext") || el.getAttribute("aria-valuenow") || "");
    if (role === "option" || role === "tab") return el.getAttribute("aria-selected") === "true" ? "selected" : "";
    if (el.isContentEditable) return clean(el.innerText).slice(0, 60);
    return "";
  };
  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const role = roleOf(el);
    const field = isField(el);
    let label = "", by = "";
    const aria = clean(el.getAttribute("aria-label"));
    const text = field && tag !== "button" && role !== "combobox" ? "" : clean(el.innerText);
    if (aria) { label = aria; by = "aria-label"; }
    else if (text && !(role === "combobox")) { label = text; by = "text"; }
    else if (el.getAttribute("aria-labelledby") && byId(el.getAttribute("aria-labelledby"))) { label = byId(el.getAttribute("aria-labelledby")); by = "label"; }
    else {
      const l = field || role === "combobox" ? labelFor(el) : "";
      if (l) { label = l; by = "label"; }
      else if (clean(el.getAttribute("title"))) { label = clean(el.getAttribute("title")); by = "title"; }
      else if (clean(el.getAttribute("placeholder"))) { label = clean(el.getAttribute("placeholder")); by = "placeholder"; }
      else if (role === "combobox" && text) { label = text; by = "text"; }
      else if (tag === "a" && el.querySelector("img[alt]")) { label = clean(el.querySelector("img[alt]").alt); by = "alt"; }
    }
    if (label.length > 80) label = label.slice(0, 77) + "…";
    const item = { tag, role, label, by: label ? by : "none", value: valueOf(el) };
    if (tag === "input" && el.type && el.type !== "text") item.type = el.type;
    if (el.getAttribute("placeholder") && by !== "placeholder") item.placeholder = clean(el.getAttribute("placeholder")).slice(0, 60);
    if (tag === "a") item.href = el.getAttribute("href");
    const tid = el.getAttribute("data-testid") || el.getAttribute("data-test") || "";
    if (tid) item.testid = tid;
    if (el.getAttribute("aria-haspopup")) item.haspopup = el.getAttribute("aria-haspopup");
    if (el.getAttribute("aria-expanded")) item.expanded = el.getAttribute("aria-expanded") === "true";
    // A button commits when it says so, or when it sits in a form without saying otherwise (the DOM default).
    if (tag === "button" && (el.getAttribute("type") === "submit" || (!el.getAttribute("type") && el.form))) item.submit = true;
    if (el.disabled || el.getAttribute("aria-disabled") === "true") item.disabled = true;
    if (tag === "select") item.options = [...el.options].map((op) => clean(op.textContent)).filter(Boolean).slice(0, 40);
    return item;
  };
  const key = (it) => `${it.tag}|${it.role}|${it.label}|${it.href || ""}|${it.type || ""}|${it.placeholder || ""}`;

  // Open overlays, outermost first, without the full-page backdrop and without the triggers that merely carry
  // data-state=open (a Radix select trigger while its list is open).
  const cands = [...document.querySelectorAll(OVERLAY)].filter(vis).filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > innerWidth * 0.97 && r.height > innerHeight * 0.97 && !/dialog/.test(roleOf(el))) return false; // the backdrop
    if (el.matches("button, a, input, [role=combobox], [role=tab], [role=menuitem], [role=option], [role=button]")) return false; // a trigger
    if (!/^(dialog|alertdialog|menu|listbox)$/.test(roleOf(el)) && el.tagName.toLowerCase() !== "dialog" && !el.querySelector(CONTROL)) return false; // an open panel with nothing to press
    return r.width >= 100 && r.height >= 30;
  });
  const explicit = (el) => /^(dialog|alertdialog|menu|listbox)$/.test(roleOf(el)) || el.tagName.toLowerCase() === "dialog";
  const overlays = cands.filter((el) =>
    // inside a dialog: read as part of the dialog
    !cands.some((other) => other !== el && other.contains(el) && /^(dialog|alertdialog)$/.test(roleOf(other))) &&
    // a bare wrapper (popper wrapper, data-state=open content) around an explicit overlay: the overlay speaks
    !cands.some((other) => other !== el && el.contains(other) && !explicit(el) && explicit(other)) &&
    // a bare open panel inside another bare open panel: the outer one speaks
    !cands.some((other) => other !== el && other.contains(el) && !explicit(el) && !explicit(other)));
  const titleOf = (el) => clean(byId(el.getAttribute("aria-labelledby")) || el.getAttribute("aria-label") || el.querySelector("h1, h2, h3, [id*=title], [data-slot=dialog-title], [data-slot=alert-dialog-title]")?.innerText || "");
  const kindOf = (el) => { const r = roleOf(el); return r === "dialog" || el.tagName.toLowerCase() === "dialog" ? "dialog" : r === "alertdialog" ? "alert dialog" : r === "menu" ? "menu" : r === "listbox" ? "list" : el.hasAttribute("data-radix-popper-content-wrapper") ? "popover" : "open panel"; };

  const seen = new Set();
  let count = 0;
  const collect = (root, inOverlay) => {
    const items = [];
    for (const el of root.querySelectorAll(CONTROL)) {
      if (count >= MAX) break;
      if (!vis(el)) continue;
      if (inOverlay === false && overlays.some((ov) => ov.contains(el))) continue;
      if (o.rail === false && el.getBoundingClientRect().x < 90) continue;
      // An option inside a listbox the overlay pass already read, or a label-wrapped input's own wrapper.
      const it = describe(el);
      const k = key(it);
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(it);
      count++;
    }
    return items;
  };
  const out = { url: location.href, title: document.title, overlays: [], controls: [] };
  for (const ov of overlays) out.overlays.push({ kind: kindOf(ov), title: titleOf(ov).slice(0, 90), controls: collect(ov, true) });
  out.controls = collect(document, false);
  out.headings = [...document.querySelectorAll("h1, h2, h3")].filter(vis).map((el) => clean(el.innerText)).filter((t) => t && t.length < 90).filter((t, i, a) => a.indexOf(t) === i).slice(0, 20);
  return out;
}

/** One control as a line a planner can copy from. */
export const formatControl = (it) => {
  const tag = `${it.tag}${it.role && it.role !== it.tag ? `[role=${it.role}]` : ""}`;
  let s = tag;
  if (it.label) s += ` "${it.label}"${it.by === "label" ? " (by its label)" : it.by === "placeholder" ? " (by its placeholder)" : it.by === "title" ? " (by its title)" : ""}`;
  else s += " (no label)";
  if (it.value) s += ` = "${it.value}"`;
  if (it.placeholder) s += ` placeholder=${JSON.stringify(it.placeholder)}`;
  if (it.type) s += ` type=${it.type}`;
  if (it.options) s += ` options: ${it.options.join(" · ")}`;
  if (it.href) s += ` → ${it.href}`;
  if (it.testid && it.testid !== it.label) s += ` (${it.testid})`;
  if (it.submit) s += " [submit]";
  if (it.disabled) s += " [disabled]";
  if (it.haspopup && !it.options) s += ` [opens a ${it.haspopup === "true" ? "menu" : it.haspopup}]`;
  return s;
};

/** The screen as lines: overlays first (title, then controls indented), then the page's controls; `max` items in all. */
export const formatScreen = (screen, max = 30, indent = "  ") => {
  const lines = [];
  let n = 0;
  for (const ov of screen.overlays || []) {
    lines.push(`${indent}${ov.kind}${ov.title ? ` "${ov.title}"` : ""}:`);
    for (const it of ov.controls) { if (n >= max) break; lines.push(`${indent}    ${formatControl(it)}`); n++; }
  }
  // With an overlay open, the page behind it is the context, not the subject: a dozen of its controls at most.
  const pageMax = (screen.overlays || []).length ? Math.min(max, n + 12) : max;
  for (const it of screen.controls || []) { if (n >= pageMax) break; lines.push(`${indent}${formatControl(it)}`); n++; }
  const total = (screen.overlays || []).reduce((a, ov) => a + ov.controls.length, 0) + (screen.controls || []).length;
  if (total > n) lines.push(`${indent}… and ${total - n} more`);
  return lines;
};

/** Read the page. */
export const readPage = (page, opts = {}) => page.evaluate(readScreen, opts).catch(() => ({ url: page.url(), title: "", overlays: [], controls: [], headings: [] }));
/** The `now on screen:` block the probe prints after every step. */
export const screenLines = async (page, max = 30) => formatScreen(await readPage(page, { max: max + 40 }), max);

// ── A select step: the one resolution the dry run and the camera share ──────────────────────────────────────

export const OPTIONS_SELECTOR = "[role=listbox] [role=option], [role=menu] [role=menuitem], [role=menu] [role=menuitemradio], [role=menu] [role=menuitemcheckbox], [role=option]";
export const LIST_SELECTOR = "[role=listbox], [role=menu]";
const norm = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
/** The index of the option matching `want`: exact, then startsWith, then contains, case-insensitive; -1 when none. */
export const matchOption = (texts, want) => {
  const w = norm(want);
  if (!w) return -1;
  const ns = texts.map(norm);
  let i = ns.findIndex((t) => t === w);
  if (i < 0) i = ns.findIndex((t) => t.startsWith(w));
  if (i < 0) i = ns.findIndex((t) => t.includes(w));
  return i;
};
/** After the trigger was clicked: wait up to `timeout` ms for a listbox/menu (or a native <select> as the trigger),
 *  and return { kind: "list" | "native" | null, options: [texts], items: [locators] }. */
export const openOptions = async (page, triggerEl, timeout = 2000) => {
  const native = await triggerEl.evaluate((el) => el.tagName.toLowerCase() === "select").catch(() => false);
  if (native) {
    const options = await triggerEl.evaluate((el) => [...el.options].map((o) => (o.textContent || "").replace(/\s+/g, " ").trim())).catch(() => []);
    return { kind: "native", options, items: [] };
  }
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const loc = page.locator(OPTIONS_SELECTOR);
    const n = await loc.count().catch(() => 0);
    if (n) {
      const items = [], options = [];
      for (let i = 0; i < Math.min(n, 60); i++) {
        const it = loc.nth(i);
        if (!(await it.isVisible().catch(() => false))) continue;
        const text = ((await it.innerText().catch(() => "")) || (await it.getAttribute("aria-label").catch(() => "")) || "").replace(/\s+/g, " ").trim();
        items.push(it); options.push(text);
      }
      if (items.length) return { kind: "list", options, items };
    }
    await page.waitForTimeout(100);
  }
  return { kind: null, options: [], items: [] };
};
/** A field named only by a <label> beside it: the selector the camera can use, from the label's words. */
export const selectorByLabel = async (page, labelText) => {
  const want = String(labelText || "").trim();
  if (!want) return null;
  const q = JSON.stringify(want);
  const lab = page.locator(`label:has-text(${q}), legend:has-text(${q}), [data-slot=label]:has-text(${q}), [data-slot=form-label]:has-text(${q})`).first();
  if (!(await lab.count().catch(() => 0))) return null;
  return lab.evaluate((l, w) => {
    const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/([^\w-])/g, "\\$1"));
    const fields = "input:not([type=hidden]), textarea, select, [role=textbox], [role=combobox], [contenteditable=true]";
    const f = l.getAttribute("for");
    let target = f ? document.getElementById(f) : null;
    if (!target) target = l.querySelector(fields);
    if (!target) target = [...document.querySelectorAll(fields)].find((el) => l.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!target) return null;
    if (target.id) return `#${esc(target.id)}`;
    const tag = target.tagName.toLowerCase();
    if (target.getAttribute("name")) return `${tag}[name="${target.getAttribute("name")}"]`;
    if (l.contains(target)) return `label:has-text(${JSON.stringify(w)}) ${tag}`;
    const text = (l.innerText || "").replace(/\s+/g, " ").trim();
    return `xpath=//label[normalize-space(.)=${JSON.stringify(text)}]/following::${tag === "input" ? "input" : tag === "textarea" ? "textarea" : "*"}[1]`;
  }, want).catch(() => null);
};

/** Words of a button that opens something (never one that commits). */
export const OPENER_RE = /^(\+|new\b|add\b|create\b|invite\b|filter\b|settings?\b|edit\b|configure\b|manage\b|customi[sz]e\b|options?\b|more\b|\.\.\.|…)/i;
/** Words of a button that commits: never pressed by an explorer. */
export const SUBMIT_RE = /\b(create|save|delete|send|pay|publish|export|confirm|remove|apply|submit|continue|next|done|ok|yes|buy|purchase|subscribe|upgrade|invite|sign out|log out|logout|disconnect|revoke|reset|archive|duplicate|move|post|share|start|run|launch|deploy|generate)\b/i;
