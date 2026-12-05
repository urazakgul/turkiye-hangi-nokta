// SVG scatter plot. Interaction: nearest-point snapping, keyboard navigation, tooltip.
import { niceTicks, logTicks } from "./scoring.js";

const NS = "http://www.w3.org/2000/svg";
const el = (name, attrs = {}, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

// Number formats: the locale comes from game.config.json (set with setLocale; browser default until then).
let nf = {};
export function setLocale(locale) {
  nf = {
    compact: new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 2 }),
    plain: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
    small: new Intl.NumberFormat(locale, { maximumSignificantDigits: 2 }),
    long: new Intl.NumberFormat(locale, { notation: "compact", compactDisplay: "long", maximumFractionDigits: 2 }),
    sig3: new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }),
  };
}
setLocale(undefined);
export const fmt = v => (Math.abs(v) >= 10000 ? nf.compact.format(v) : v !== 0 && Math.abs(v) < 1 ? nf.small.format(v) : nf.plain.format(v));
export const fmtLong = v => (Math.abs(v) >= 10000 ? nf.long.format(v) : fmt(v));
// Log axis label: 3 significant digits (removes floating-point residue: 9.999999 -> 10).
const fmtLogTick = v => (Math.abs(v) >= 10000 ? nf.compact.format(+v.toPrecision(3)) : nf.sig3.format(+v.toPrecision(12)));

export function createChart(host, { onSelect, tooltipText, tickSpacing, resetLabel }) {
  const svg = el("svg", { class: "chart", role: "img", "aria-label": "Serpilme diyagramı" });
  host.appendChild(svg);
  const tip = document.createElement("div");
  tip.className = "tip"; tip.hidden = true;
  host.appendChild(tip);
  host.tabIndex = 0;
  const resetBtn = document.createElement("button");
  resetBtn.type = "button"; resetBtn.className = "btn zoom-reset"; resetBtn.textContent = resetLabel; resetBtn.hidden = true;
  host.appendChild(resetBtn);

  let data = null;
  let scales = { x: "linear", y: "linear" };
  let selectedId = null, hoverId = null, reveal = null;
  let geom = null;
  let xOrder = [], yOrder = [];
  let view = null;            // zoom window in axis space (log10 for log axes); null = whole data
  let cur = null;             // domain and layout of the last draw, used to turn pixels back into values
  let drag = null;            // rectangle being dragged: {x, y, cx, cy, on, id}
  let suppressClick = false;

  const css = n => getComputedStyle(host).getPropertyValue(n).trim();

  function layout() {
    const w = host.clientWidth || 600;
    const h = host.clientHeight || 360;
    const m = { t: 12, r: 16, b: 34, l: 52 };
    return { w, h, m, iw: w - m.l - m.r, ih: h - m.t - m.b };
  }

  function domain(values, scale) {
    const v = scale === "log" ? values.map(Math.log10) : values;
    const lo = Math.min(...v), hi = Math.max(...v);
    const pad = (hi - lo || 1) * 0.06;
    return [lo - pad, hi + pad];
  }

  function draw() {
    svg.replaceChildren();
    if (!data) return;
    const L = layout();
    svg.setAttribute("viewBox", `0 0 ${L.w} ${L.h}`);
    const { points } = data;
    let [x0, x1] = domain(points.map(p => p.x), scales.x);
    let [y0, y1] = domain(points.map(p => p.y), scales.y);
    if (view) { [x0, x1] = view.x; [y0, y1] = view.y; }
    cur = { x0, x1, y0, y1, L };
    resetBtn.hidden = !view;
    const tx = v => (scales.x === "log" ? Math.log10(v) : v), ty = v => (scales.y === "log" ? Math.log10(v) : v);
    const sx = v => L.m.l + ((tx(v) - x0) / (x1 - x0)) * L.iw;
    const sy = v => L.m.t + L.ih - ((ty(v) - y0) / (y1 - y0)) * L.ih;

    const nx = Math.max(3, Math.floor(L.iw / tickSpacing.x)), ny = Math.max(3, Math.floor(L.ih / tickSpacing.y));
    const xt = scales.x === "log" ? logTicks(Math.pow(10, x0), Math.pow(10, x1), nx) : niceTicks(x0, x1, nx);
    const yt = scales.y === "log" ? logTicks(Math.pow(10, y0), Math.pow(10, y1), ny) : niceTicks(y0, y1, ny);

    const grid = el("g", { class: "grid" }, svg);
    for (const t of yt) {
      const y = sy(t);
      el("line", { x1: L.m.l, x2: L.m.l + L.iw, y1: y, y2: y }, grid);
      el("text", { x: L.m.l - 8, y: y + 4, "text-anchor": "end", class: "tick" }, grid).textContent = scales.y === "log" ? fmtLogTick(t) : fmt(t);
    }
    for (const t of xt) {
      const x = sx(t);
      el("line", { x1: x, x2: x, y1: L.m.t, y2: L.m.t + L.ih }, grid);
      el("text", { x, y: L.m.t + L.ih + 20, "text-anchor": "middle", class: "tick" }, grid).textContent = scales.x === "log" ? fmtLogTick(t) : fmt(t);
    }
    el("line", { x1: L.m.l, x2: L.m.l + L.iw, y1: L.m.t + L.ih, y2: L.m.t + L.ih, class: "axis" }, svg);
    el("line", { x1: L.m.l, x2: L.m.l, y1: L.m.t, y2: L.m.t + L.ih, class: "axis" }, svg);

    const inside = (px, py) => px >= L.m.l - 1 && px <= L.m.l + L.iw + 1 && py >= L.m.t - 1 && py <= L.m.t + L.ih + 1;
    geom = points.map(p => { const px = sx(p.x), py = sy(p.y); return { id: p.id, px, py, p, vis: inside(px, py) }; });
    const shown = geom.filter(g => g.vis);
    xOrder = [...shown].sort((a, b) => a.px - b.px).map(g => g.id);
    yOrder = [...shown].sort((a, b) => b.py - a.py).map(g => g.id);

    const defs = el("defs", {}, svg);
    el("rect", { x: L.m.l, y: L.m.t, width: L.iw, height: L.ih }, el("clipPath", { id: "plotClip" }, defs));
    const plot = el("g", { "clip-path": "url(#plotClip)" }, svg);
    const dots = el("g", { class: "dots" }, plot);
    const focusId = reveal && reveal.focusId;
    // draw the focus point last so it stays on top
    const pickedId = reveal ? reveal.guessId : selectedId;
    const rank = g => (g.id === focusId ? 2 : g.id === pickedId ? 1 : 0);
    const ordered = shown.sort((a, b) => rank(a) - rank(b));
    for (const g of ordered) {
      const isFocus = g.id === focusId, isPick = g.id === pickedId && !isFocus;
      const c = el("circle", { cx: g.px, cy: g.py, r: isFocus ? 8 : 5, class: "dot" + (isFocus ? " focus" : "") + (isPick ? " pick" : "") + (reveal && !isFocus && !isPick ? " dim" : "") }, dots);
      c.dataset.id = g.id;
    }

    if (reveal) {
      const f = geom.find(g => g.id === reveal.focusId), g = geom.find(g => g.id === reveal.guessId);
      if (f && g && f.id !== g.id) {
        const ln = el("line", { x1: g.px, y1: g.py, x2: f.px, y2: f.py, class: "link" }, plot);
        plot.insertBefore(ln, dots);
        el("circle", { cx: g.px, cy: g.py, r: 9, class: "ring guess" }, plot);
      }
      if (f && f.vis) {
        const lab = el("text", { x: f.px, y: f.py - 14, "text-anchor": f.px > L.w - 70 ? "end" : "middle", class: "focus-label" }, svg);
        lab.textContent = reveal.focusLabel;
      }
    } else if (selectedId) {
      const g = geom.find(g => g.id === selectedId);
      if (g) el("circle", { cx: g.px, cy: g.py, r: 9, class: "ring sel" }, plot);
    }
    if (hoverId && hoverId !== selectedId) {
      const g = geom.find(g => g.id === hoverId);
      if (g) el("circle", { cx: g.px, cy: g.py, r: 8, class: "ring hover" }, plot);
    }
    if (drag && drag.on) {
      const r = dragRect();
      el("rect", { x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0, class: "zoom-box" }, svg);
    }
  }

  // The dragged rectangle, clamped to the plot area.
  function dragRect() {
    const { L } = cur, cl = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    const xa = cl(drag.x, L.m.l, L.m.l + L.iw), xb = cl(drag.cx, L.m.l, L.m.l + L.iw);
    const ya = cl(drag.y, L.m.t, L.m.t + L.ih), yb = cl(drag.cy, L.m.t, L.m.t + L.ih);
    return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: Math.min(ya, yb), y1: Math.max(ya, yb) };
  }

  function zoomTo(r) {
    const { x0, x1, y0, y1, L } = cur;
    const vx = px => x0 + ((px - L.m.l) / L.iw) * (x1 - x0), vy = py => y1 - ((py - L.m.t) / L.ih) * (y1 - y0);
    view = { x: [vx(r.x0), vx(r.x1)], y: [vy(r.y1), vy(r.y0)] };
  }

  function nearest(ev) {
    const r = svg.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = null, bd = Infinity;
    for (const g of geom || []) {
      if (!g.vis) continue;
      const d = (g.px - x) ** 2 + (g.py - y) ** 2;
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }

  function showTip(g) {
    if (!g) { tip.hidden = true; return; }
    tip.hidden = false;
    tip.textContent = "";
    for (const line of tooltipText(g.p)) {
      const d = document.createElement("div");
      d.className = line.strong ? "v" : "l";
      d.textContent = line.text;
      tip.appendChild(d);
    }
    const hr = host.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const left = g.px + (sr.left - hr.left), top = g.py + (sr.top - hr.top);
    tip.style.left = Math.min(Math.max(left + 14, 0), hr.width - tip.offsetWidth - 4) + "px";
    tip.style.top = Math.max(top - tip.offsetHeight - 12, 0) + "px";
  }

  const DRAG_MIN = 8, BOX_MIN = 12;                    // pixels: movement that starts a drag, smallest zoom rectangle
  const local = ev => { const r = svg.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  svg.addEventListener("pointerdown", ev => {
    if (ev.button !== 0 || !cur) return;
    const [x, y] = local(ev);
    drag = { x, y, cx: x, cy: y, on: false, id: ev.pointerId };
  });
  svg.addEventListener("pointermove", ev => {
    if (drag) {
      [drag.cx, drag.cy] = local(ev);
      if (!drag.on && Math.hypot(drag.cx - drag.x, drag.cy - drag.y) > DRAG_MIN) {
        drag.on = true; hoverId = null; tip.hidden = true;
        try { svg.setPointerCapture(drag.id); } catch {}
      }
      if (drag.on) { draw(); return; }
    }
    const g = nearest(ev);
    hoverId = g ? g.id : null; draw(); showTip(g);
  });
  const endDrag = ev => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.on) return;
    if (ev.type === "pointerup") {
      d.cx = local(ev)[0]; d.cy = local(ev)[1]; drag = d;
      const r = dragRect(); drag = null;
      if (r.x1 - r.x0 >= BOX_MIN && r.y1 - r.y0 >= BOX_MIN) zoomTo(r);
      suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    }
    draw();
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("pointerleave", () => { if (drag && drag.on) return; hoverId = null; tip.hidden = true; draw(); });
  const resetZoom = () => { view = null; tip.hidden = true; draw(); };
  resetBtn.addEventListener("click", resetZoom);
  svg.addEventListener("click", ev => {
    if (suppressClick) { suppressClick = false; return; }
    if (reveal) return;
    const g = nearest(ev);
    if (g) { selectedId = g.id; draw(); showTip(g); onSelect(g.id); }
  });

  // Keyboard: ←/→ walk in x order, ↑/↓ walk in y order.
  host.addEventListener("keydown", ev => {
    if (ev.key === "Escape" && view) { resetZoom(); return; }
    if (reveal || !geom) return;
    const step = { ArrowRight: [xOrder, 1], ArrowLeft: [xOrder, -1], ArrowUp: [yOrder, 1], ArrowDown: [yOrder, -1] }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const [ord, dir] = step;
    let i = ord.indexOf(selectedId);
    i = i < 0 ? (dir > 0 ? 0 : ord.length - 1) : (i + dir + ord.length) % ord.length;
    selectedId = ord[i]; draw();
    const g = geom.find(g => g.id === selectedId); showTip(g); onSelect(selectedId);
  });

  new ResizeObserver(() => draw()).observe(host);

  return {
    setData(d) { data = d; scales = { x: d.xScale || "linear", y: d.yScale || "linear" }; selectedId = hoverId = null; reveal = null; view = null; tip.hidden = true; draw(); },
    setScales(x, y) { scales = { x, y }; view = null; draw(); },
    reveal(r) { reveal = r; selectedId = null; draw(); },
    get selected() { return selectedId; },
  };
}
