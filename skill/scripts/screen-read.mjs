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
  const key = (it) => `${it.tag}|${it.role}|${it.label}|${it.context || ""}|${it.tile ? it.tile.group : ""}|${it.href || ""}|${it.type || ""}|${it.placeholder || ""}`;
  const q = (s) => JSON.stringify(String(s));
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/([^\w-])/g, "\\$1"));
  const norm = (t) => clean(t).toLowerCase();

  // ── TILES (1.50.2, eval 2026-12-01: "my click on the Trend type timed out", "I couldn't match the Admin role
  // button"). A choice drawn as a card — a radio tile, a pressed/selected tile, a <label> wrapping a radio, a button
  // whose text is a bold title over a sentence, a bare div with cursor: pointer inside a dialog — is named by its
  // TITLE, not its whole paragraph, printed as `tile "Trend" (button under "Type") — One metric over time… →
  // button:has-text("Trend")`, with the selector shape to copy.
  const TILE_ONLY = '[aria-pressed], [aria-selected], [data-state], [tabindex="0"], label:has(input[type=radio]), label:has(input[type=checkbox])';
  const TILE_SCOPE = "form, dialog, [role=dialog], [role=alertdialog], [aria-modal=true], [role=radiogroup], [role=group], fieldset";
  const TITLE_EL = "h1, h2, h3, h4, h5, h6, b, strong, [data-slot*=title], [class*=title], [class*=heading], [class*=name], [class*=label]";
  const ownText = (el) => clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" "));
  /** The short title of a card-shaped element and the rest of its words; null when it has no short title. */
  const titleAndRest = (el) => {
    const all = clean(el.innerText);
    if (!all) return null;
    // A bold title over a sentence ("Trend / One metric over time, day by day.") is named by the title; a short text
    // with no title element is its own name.
    const t = [...el.querySelectorAll(TITLE_EL)].map((x) => clean(x.innerText)).find((x) => x && x.length <= 40 && x.length < all.length);
    if (t) return { title: t, rest: clean(all.replace(t, "")).slice(0, 90) };
    if (all.length <= 40) return { title: all, rest: "" };
    return null;
  };
  const tileState = (el) => {
    const ac = el.getAttribute("aria-checked"), ap = el.getAttribute("aria-pressed"), as = el.getAttribute("aria-selected"), ds = el.getAttribute("data-state");
    if (ac) return ac === "true" ? "checked" : "not checked";
    if (ap) return ap === "true" ? "pressed" : "not pressed";
    if (as) return as === "true" ? "selected" : "not selected";
    if (ds && /^(checked|unchecked|on|off|active|inactive|selected)$/.test(ds)) return ds;
    const inp = el.matches("label") ? el.querySelector("input[type=radio], input[type=checkbox]") : null;
    if (inp) return inp.checked ? "checked" : "not checked";
    const cls = (String(el.className || "").match(/(^|\s)(selected|active|checked|current|on)(\s|$)/i) || [])[2]; if (cls) return `${cls.toLowerCase()} (by its class)`;
    return "";
  };
  /** The words over a group of tiles ("Type", "Role"): a legend, the group's label, or the short text just before the tiles. */
  const groupOf = (el) => {
    const g = el.closest("[role=radiogroup], [role=group], fieldset");
    if (g) { const t = clean(g.getAttribute("aria-label") || byId(g.getAttribute("aria-labelledby")) || g.querySelector("legend")?.innerText || ""); if (t && t.length <= 40) return t; }
    const isTileLike = (x) => x !== null && x.nodeType === 1 && x.tagName === el.tagName && clean(x.innerText).length > 0;
    let p = el.parentElement;
    for (let d = 0; p && d < 2; d++, p = p.parentElement) {
      const kids = [...p.children];
      if (kids.filter(isTileLike).length < 2) continue;
      const first = kids.find((k) => !isTileLike(k) && !k.matches(CONTROL) && !k.querySelector(CONTROL));
      const lead = first && kids.indexOf(first) < kids.findIndex(isTileLike) ? clean(first.innerText) : "";
      if (lead && lead.length <= 40) return lead;
      const prev = p.previousElementSibling;
      if (prev && !prev.matches(CONTROL) && !prev.querySelector(CONTROL)) { const t = clean(prev.innerText); if (t && t.length <= 40) return t; }
    }
    return "";
  };
  /** Inside an open dialog the shape starts with the dialog, or the first match is a look-alike behind the backdrop
   *  (the planner's "Trend" click of 2026-12-01 timed out on a button under the dialog). */
  const MODAL = "[role=dialog], [role=alertdialog], dialog[open], [aria-modal=true]";
  const scopeOf = (el) => { const m = el.closest(MODAL); return m ? (roleOf(m) ? `[role=${roleOf(m)}] ` : m.tagName.toLowerCase() === "dialog" ? "dialog " : "[aria-modal=true] ") : ""; };
  /** The selector shape a planner copies for a tile. */
  const tileSelector = (el, title, kind) => {
    const tid = el.getAttribute("data-testid") || el.getAttribute("data-test");
    if (tid) return `[data-testid=${q(tid)}]`;
    const base = scopeOf(el) + tileBase(el, title, kind);
    // "Trend" inside a sibling "Trend by country": the tile's own exact text tells them apart.
    const clash = el.parentElement && [...el.parentElement.children].some((x) => x !== el && norm(x.innerText).includes(norm(title)) && norm(x.innerText) !== norm(title));
    return clash && !/\[data-value|text=/.test(base) ? `${base} >> text=${q(title)}` : base;
  };
  const tileBase = (el, title, kind) => {
    const dv = el.getAttribute("data-value") || el.getAttribute("value");
    if (dv && el.tagName.toLowerCase() !== "input" && el.tagName.toLowerCase() !== "button") return `[data-value='${dv}']`;
    if (kind === "label") return `label:has-text(${q(title)})`;
    const role = roleOf(el);
    if (role) return `[role=${role}]:has-text(${q(title)})`;
    const tag = el.tagName.toLowerCase();
    if (tag === "button" || tag === "a") return `${tag}:has-text(${q(title)})`;
    if (el.hasAttribute("aria-pressed")) return `[aria-pressed]:has-text(${q(title)})`;
    if (el.hasAttribute("aria-selected")) return `[aria-selected]:has-text(${q(title)})`;
    if (el.hasAttribute("data-state")) return `[data-state]:has-text(${q(title)})`;
    if (el.getAttribute("tabindex") === "0") return `[tabindex="0"]:has-text(${q(title)})`;
    return `text=${q(title)}`;
  };
  /** Is this control drawn as a tile? Returns the tile facts or null. */
  const tileOf = (el, kind) => {
    const tag = el.tagName.toLowerCase();
    const role = roleOf(el);
    const tr = titleAndRest(el);
    if (!tr) return null;
    const flagged = /^(radio|option|menuitemradio)$/.test(role) || el.hasAttribute("aria-pressed") || el.hasAttribute("aria-selected") || /^(checked|unchecked|on|off|active|inactive|selected)$/.test(el.getAttribute("data-state") || "") || kind === "label" || kind === "pointer" || (kind === "flag" && el.getAttribute("tabindex") === "0" && !tr.rest && el.closest(TILE_SCOPE));
    // A button whose words are a title over a sentence, inside a dialog or a form: a card-style choice (Meridian's
    // report types and roles are <button><b>Trend</b><small>One metric over time…</small></button>).
    const cardButton = (tag === "button" || role === "button") && tr.rest && el.closest(TILE_SCOPE);
    if (!flagged && !cardButton) return null;
    return { title: tr.title, rest: tr.rest, state: tileState(el), group: groupOf(el), selector: tileSelector(el, tr.title, kind), kind: kind === "label" ? "label" : kind === "pointer" ? tag : role ? `${tag !== "div" && tag !== "span" ? tag + " " : ""}role=${role}` : tag };
  };
  const describeTile = (el, kind) => {
    const t = tileOf(el, kind);
    if (!t) return null;
    const item = { tag: el.tagName.toLowerCase(), role: roleOf(el), label: t.title, by: "text", value: "", tile: t };
    if (el.disabled || el.getAttribute("aria-disabled") === "true") item.disabled = true;
    return item;
  };
  /** Bare clickable tiles inside dialogs and forms: not a control, not inside one, cursor: pointer, a short text of their own. */
  const pointerTiles = (root) => {
    const out = [];
    for (const scope of root.querySelectorAll(TILE_SCOPE)) {
      if (!vis(scope)) continue;
      for (const el of scope.querySelectorAll("*")) {
        if (out.length >= 40) return out;
        if (el.matches(CONTROL) || el.closest(CONTROL) || el.querySelector(CONTROL) || el.matches("svg, svg *, label")) continue;
        if (!vis(el)) continue;
        const text = clean(el.innerText);
        if (!text || text.length > 40) continue;
        if (getComputedStyle(el).cursor !== "pointer") continue;
        // The outermost element of a chain that shares the text: the parent speaks for its spans.
        const p = el.parentElement;
        if (p && !p.matches(CONTROL) && clean(p.innerText) === text && getComputedStyle(p).cursor === "pointer") continue;
        out.push(el);
      }
    }
    return out;
  };

  // ── CONTEXT NAMES (1.50.2, eval 2026-12-01: "on Integrations I found only a Disconnect and a Connect button, with
  // no name"). A button or link whose name is generic, or repeats on the page, is told apart by the card it sits
  // in: `button "Disconnect" (in "Segment") → div.integration:has-text("Segment") >> button:has-text("Disconnect")`.
  const GENERIC = /^(connect|disconnect|edit|delete|remove|open|view|manage|configure|add|install|uninstall|enable|disable|more|settings|details|options|actions|copy|download|upload|rename|duplicate|archive|restore|retry|run|pause|resume|stop|start|select|choose|change|update|upgrade|invite|share|export|import|preview|learn more|see all|show more|view all|\+|…|\.\.\.)$/i;
  const NAMED = "a[href], button, [role=button], [role=menuitem]";
  const nameOf = (el) => clean(el.getAttribute("aria-label")) || byId(el.getAttribute("aria-labelledby")) || clean(el.innerText) || clean(el.getAttribute("title"));
  let nameCounts = null;
  const repeats = (name, tag) => {
    if (!nameCounts) { nameCounts = new Map(); for (const c of document.querySelectorAll(NAMED)) { if (!vis(c)) continue; const n = norm(nameOf(c)); if (!n) continue; nameCounts.set(n, (nameCounts.get(n) || 0) + 1); const k = `${c.tagName.toLowerCase()}|${n}`; nameCounts.set(k, (nameCounts.get(k) || 0) + 1); } }
    return (nameCounts.get(tag ? `${tag}|${norm(name)}` : norm(name)) || 0) > 1;
  };
  const cardTitle = (card, el) => {
    for (const t of card.querySelectorAll(TITLE_EL)) {
      if (t === el || el.contains(t) || t.contains(el) || t.closest(CONTROL)) continue;
      const own = ownText(t) || clean(t.innerText);
      if (own && own.length >= 2 && own.length <= 40) return own;
    }
    // No title element: the first short text leaf that is not inside a control (never a 1-letter avatar).
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = clean(n.textContent);
      if (t.length < 2 || t.length > 40 || n.parentElement.closest(CONTROL) || !vis(n.parentElement)) continue;
      return t;
    }
    return "";
  };
  const cardSelector = (card) => {
    const tid = card.getAttribute("data-testid") || card.getAttribute("data-test");
    if (tid) return `[data-testid=${q(tid)}]`;
    const tag = card.tagName.toLowerCase();
    const cls = [...card.classList].find((c) => !/^(flex|grid|block|relative|absolute|w-|h-|p-|m-|gap-|items-|justify-|rounded|border|bg-|text-|shadow|group|peer)/.test(c));
    if (cls) return `${tag}.${esc(cls)}`;
    if (roleOf(card)) return `${tag}[role=${roleOf(card)}]`;
    if (card.getAttribute("data-slot")) return `${tag}[data-slot=${q(card.getAttribute("data-slot"))}]`;
    return tag;
  };
  /** The card a generic button belongs to: the nearest ancestor that holds no second control of the same name, and a title. */
  const contextOf = (el, name) => {
    const n = norm(name);
    const tag = el.tagName.toLowerCase();
    const mine = `${tag}:has-text(${q(name)})`;
    const scope = scopeOf(el);
    const nth = () => {
      const all = [...document.querySelectorAll(tag)].filter((c) => vis(c) && norm(nameOf(c)) === n);
      if (all.length < 2) return null;
      // The one of its name inside the open dialog: the dialog is the shape (never an index while a dialog is up).
      if (scope && all.filter((c) => c.closest(MODAL)).length === 1 && el.closest(MODAL)) return { title: "", selector: scope + mine };
      const i = all.indexOf(el);
      return i >= 0 ? { title: "", selector: `:nth-match(${mine}, ${i + 1})` } : null;
    };
    let p = el.parentElement;
    for (let d = 0; p && d < 8 && p !== document.body; d++, p = p.parentElement) {
      if (p.matches(OVERLAY) || p.matches("form, main, nav, header, footer, table, tbody, ul, ol")) break;
      if ([...p.querySelectorAll(NAMED)].some((c) => c !== el && !c.contains(el) && norm(nameOf(c)) === n)) break; // a list, not a card
      const title = cardTitle(p, el);
      if (!title) continue;
      const sel = cardSelector(p);
      const cards = [...document.querySelectorAll(sel)].filter((c) => vis(c) && norm(c.innerText).includes(norm(title)) && [...c.querySelectorAll(NAMED)].some((x) => norm(nameOf(x)) === n) && !c.querySelector(`${sel}`));
      if (cards.length === 1 && cards[0] === p) return { title, selector: `${scope}${sel}:has-text(${q(title)}) >> ${mine}` };
      return { title, selector: (nth() || {}).selector || `${scope}${sel}:has-text(${q(title)}) >> ${mine}` };
    }
    return nth();
  };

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
    // Controls, then the tile-only elements (pressed/selected/radio labels), then bare pointer tiles in dialogs and
    // forms — in document order, so a tile lands where a person sees it.
    const pointer = new Set(pointerTiles(root));
    const all = [...root.querySelectorAll(`${CONTROL}, ${TILE_ONLY}`), ...pointer].filter((el, i, a) => a.indexOf(el) === i);
    all.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    for (const el of all) {
      if (count >= MAX) break;
      if (!vis(el)) continue;
      if (inOverlay === false && overlays.some((ov) => ov.contains(el))) continue;
      if (o.rail === false && el.getBoundingClientRect().x < 90) continue;
      let it;
      if (el.matches(CONTROL)) {
        // A radio/checkbox inside a <label> tile: the label speaks for it.
        if (el.matches("input[type=radio], input[type=checkbox]") && el.closest("label") && vis(el.closest("label"))) continue;
        it = describeTile(el, "control") || describe(el);
        // A generic or repeated name (Connect, Disconnect, Open, Edit…) is told apart by its card.
        if (!it.tile && it.label && (it.by === "text" || it.by === "aria-label") && el.matches(NAMED) && (it.tag === "a" ? repeats(it.label, "a") : GENERIC.test(it.label) || repeats(it.label))) {
          const c = contextOf(el, it.label);
          if (c) { if (c.title) it.context = c.title; it.selector = c.selector; }
        }
      } else if (pointer.has(el)) {
        if (el.closest(CONTROL)) continue;
        it = describeTile(el, "pointer");
      } else {
        if (el.closest(CONTROL) && !el.matches("label")) continue;
        if (!el.matches("label") && el.querySelector(CONTROL)) continue;
        it = describeTile(el, el.matches("label") ? "label" : "flag");
      }
      if (!it) continue;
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
  if (it.tile) {
    // tile "Trend" (button under "Type", checked) — One metric over time, day by day. → button:has-text("Trend")
    const t = it.tile;
    const facts = [t.kind + (t.group ? ` under "${t.group}"` : ""), t.state].filter(Boolean).join(", ");
    return `tile "${it.label}" (${facts})${t.rest ? ` — ${t.rest}` : ""}${it.disabled ? " [disabled]" : ""} → ${t.selector}`;
  }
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
  if (it.context) s += ` (in "${it.context}")`;
  if (it.selector) s += ` → ${it.selector}`;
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
