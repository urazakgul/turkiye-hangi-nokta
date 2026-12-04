import { pickPair, scoreGuess, otherScores, beatPercentile, tierFor } from "./scoring.js";
import { createChart, fmtLong as fmt, setLocale } from "./chart.js";
import { inflect, inflectNumber } from "./turkish.js";
import { drawCertificate, certificateId } from "./certificate.js";

const $ = id => document.getElementById(id);
// Shrinks the headline until it fits on one line.
function fitHeadline(el) {
  el.style.fontSize = "";
  const avail = el.clientWidth, need = el.scrollWidth;
  if (need > avail) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * avail / need * cfg.fitMargin) + "px";
}
// Start screen: scales all text to the card height with one multiplier (--k), then fits the headline to the width.
function fitStart() {
  const card = $("start");
  if (card.hidden) return;
  const stack = card.querySelector(".stack"), h2 = stack.querySelector("h2");
  const cs = getComputedStyle(card);
  const avail = card.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  let k = 1;
  for (let i = 0; i < 8; i++) {
    stack.style.setProperty("--k", k);
    fitHeadline(h2);
    const need = stack.offsetHeight;
    if (need <= avail) break;
    k *= (avail / need) * cfg.fitMargin;
  }
}
window.addEventListener("resize", fitStart);

const show = name => {
  for (const s of ["loading", "start", "round", "end", "error"]) $(s).hidden = s !== name;
  fitStart();
};
let cfg, data, chart, seen, game, current, one, regionNames, focusName;
const userScale = { x: "linear", y: "linear" };
const radios = ax => document.querySelectorAll(`input[name="scale${ax.toUpperCase()}"]`);
const getScale = ax => ([...radios(ax)].find(r => r.checked) || {}).value || "linear";

function countryName(id) {
  const c = data.countries[id];
  if (!c) return id;
  try { return (regionNames && regionNames.of(c.iso2)) || c.name; } catch { return c.name; }
}
// ---- Indicator name translation with the browser's built-in Translator API ----
// Runs on the user's device (no server, key or fee). The option stays hidden when the browser lacks support.
let caps = null, translator = null, translateOn = false, capSeq = 0;
const translated = new Map();
const targetLang = () => new Intl.Locale(cfg.locale).language;

async function translateName(name) {
  if (!translated.has(name)) translated.set(name, await translator.translate(name));
  return translated.get(name);
}

async function showCaps() {
  if (!caps) return;
  const my = ++capSeq;
  for (const ax of ["x", "y"]) {                       // show the original name first; the translation replaces it when ready
    const el = $("cap" + ax.toUpperCase());
    el.lang = cfg.sourceLanguage; el.textContent = el.title = indLabel(caps[ax]);
  }
  if (!translateOn || !translator) return;
  for (const ax of ["x", "y"]) {
    const ind = data.indicators[caps[ax]];
    try {
      const tr = await translateName(ind.name);
      if (my !== capSeq) return;
      const el = $("cap" + ax.toUpperCase());
      el.lang = targetLang(); el.textContent = `${tr} (${ind.year})`; el.title = indLabel(caps[ax]);   // the tooltip keeps the original name
    } catch { /* on failure the original name stays */ }
  }
}

async function setupTranslation() {
  if (!("Translator" in self)) return;
  const opts = { sourceLanguage: cfg.sourceLanguage, targetLanguage: targetLang() };
  try { if ((await Translator.availability(opts)) === "unavailable") return; } catch { return; }
  const box = $("trCheck"), text = $("trText"), label = text.textContent;
  $("trToggle").hidden = false;
  box.addEventListener("change", async () => {
    translateOn = box.checked;
    if (translateOn && !translator) {
      box.disabled = true; $("startBtn").disabled = true;      // Start stays disabled until the model is downloaded
      try {
        translator = await Translator.create({
          ...opts,
          monitor: m => m.addEventListener("downloadprogress", e => { text.textContent = `Çeviri modeli indiriliyor… %${Math.round(e.loaded * 100)}`; }),
        });
      } catch { translateOn = box.checked = false; }
      text.textContent = label; box.disabled = false; $("startBtn").disabled = false;
    }
    showCaps();
  });
}

const indLabel = code => `${data.indicators[code].name} (${data.indicators[code].year})`;

function loadSeen() {
  try { return new Set(JSON.parse(sessionStorage.getItem(cfg.storageKey) || "[]")); } catch { return new Set(); }
}
function saveSeen() {
  try { sessionStorage.setItem(cfg.storageKey, JSON.stringify([...seen])); } catch { /* storage can be unavailable (private mode) */ }
}

// Fills the {focus}, {focus:dat}, {focus:gen} and {focus:acc} placeholders with the focus country name (with matching suffixes).
function fillFocusTokens(name) {
  const re = /\{focus(?::(dat|gen|acc))?\}/g;
  const sub = s => s.replace(re, (m, k) => (k ? inflect(name, k) : name));
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (re.test(n.nodeValue)) { re.lastIndex = 0; n.nodeValue = sub(n.nodeValue); }
  for (const e of document.querySelectorAll("*")) {
    for (const a of ["aria-label", "title", "placeholder", "content"]) {
      const v = e.getAttribute(a);
      if (v && /\{focus/.test(v)) e.setAttribute(a, sub(v));
    }
  }
}

async function init() {
  try {
    cfg = await (await fetch("game.config.json")).json();
    data = await (await fetch(cfg.dataUrl)).json();
  } catch (e) {
    $("errorText").textContent = "Veri yüklenemedi. Sayfayı yenileyip tekrar dene.";
    show("error"); return;
  }
  setLocale(cfg.locale);
  one = new Intl.NumberFormat(cfg.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  try { regionNames = new Intl.DisplayNames([cfg.locale], { type: "region" }); } catch { regionNames = null; }
  focusName = countryName(data.focus);
  fillFocusTokens(focusName);
  $("nameInput").maxLength = cfg.nameMaxLength;
  $("ruleRounds").textContent = `Oyun ${cfg.rounds} tur sürer.`;
  seen = loadSeen();
  chart = createChart($("chartHost"), { onSelect, tooltipText, tickSpacing: cfg.tickSpacing });
  const n = Object.keys(data.indicators).length;
  $("dataInfo").textContent = `Toplamda ${n} istatistik ve ${Object.keys(data.countries).length} ülke olup her istatistikte ${inflect(focusName, "gen")} en güncel yılı esas alınmaktadır.`;
  $("startBtn").onclick = startGame;
  $("nextBtn").onclick = nextRound;
  $("confirmBtn").onclick = confirmGuess;
  for (const ax of ["x", "y"]) {
    for (const r of radios(ax)) r.addEventListener("change", () => { userScale[ax] = getScale(ax); applyScales(); });
  }
  $("tableBtn").onclick = () => $("tableDialog").showModal();
  $("closeDlg").onclick = () => $("tableDialog").close();
  $("againBtn").onclick = () => show("start");
  $("nameInput").addEventListener("input", renderCertificate);
  $("downloadBtn").onclick = downloadCertificate;
  setupTranslation();
  show("start");
}

function startGame() {
  game = { round: 0, results: [] };
  nextRound();
}

function nextRound() {
  if (game.round >= cfg.rounds) return endGame();
  const pair = pickPair(data.indicators, data.focus, seen, { attempts: cfg.pickAttempts, minPoints: cfg.minPoints, sameYear: cfg.sameYear });
  if (!pair) return endGame();                       // pool exhausted
  seen.add(pair.key); saveSeen();

  const [a, b] = Math.random() < 0.5 ? [pair.a, pair.b] : [pair.b, pair.a];
  const A = data.indicators[a], B = data.indicators[b];
  const points = pair.ids.map(id => ({ id, x: A.v[id], y: B.v[id] }));
  current = { a, b, points, revealed: false };
  // Log scale needs every value on the axis to be positive; otherwise the option stays disabled.
  const can = { x: points.every(p => p.x > 0), y: points.every(p => p.y > 0) };
  for (const ax of ["x", "y"]) {
    for (const r of radios(ax)) {
      if (r.value === "log") r.disabled = !can[ax];
      r.checked = r.value === (can[ax] ? userScale[ax] : "linear");
    }
    $("note" + ax.toUpperCase()).hidden = can[ax];
  }

  game.round++;
  $("hudRound").textContent = `Tur ${game.round} / ${cfg.rounds}`;
  $("hudTotal").textContent = `Toplam ${one.format(game.results.reduce((s, r) => s + r.score, 0))}`;
  caps = { x: a, y: b };
  showCaps();
  $("status").textContent = `${points.length} nokta var. Bir noktaya tıkla ya da ok tuşlarıyla gez.`;
  $("confirmBtn").disabled = true;
  $("pick").hidden = false; $("result").hidden = true;
  show("round");
  chart.setData({ points, xScale: getScale("x"), yScale: getScale("y") });
  $("chartHost").focus({ preventScroll: true });
}

function applyScales() {
  chart.setScales(getScale("x"), getScale("y"));
}

function tooltipText(p) {
  const rows = [];
  if (current.revealed) rows.push({ text: countryName(p.id), strong: true });
  rows.push({ text: `X: ${fmt(p.x)}`, strong: !current.revealed }, { text: `Y: ${fmt(p.y)}`, strong: !current.revealed });
  return rows;
}

function onSelect(id) {
  const p = current.points.find(p => p.id === id);
  $("confirmBtn").disabled = false;
  $("status").textContent = `Seçili nokta: X = ${fmt(p.x)}, Y = ${fmt(p.y)}`;
}

function confirmGuess() {
  const guessId = chart.selected;
  if (!guessId) return;
  const r = scoreGuess(current.points, data.focus, guessId);
  current.revealed = true;
  game.results.push({ score: r.score, exact: guessId === data.focus, n: r.n, pool: otherScores(current.points, data.focus) });
  chart.reveal({ focusId: data.focus, guessId, focusLabel: countryName(data.focus) });

  $("scoreNum").textContent = one.format(r.score);
  $("scoreText").textContent = guessId === data.focus
    ? `Tam isabet! ${r.n} nokta arasından ${inflect(focusName, "acc")} buldun.`
    : `Seçtiğin nokta ${countryName(guessId)} idi; ${inflect(focusName, "dat")} ${r.nearestRank}. en yakın nokta (${r.n} nokta).`;
  $("hudTotal").textContent = `Toplam ${one.format(game.results.reduce((s, x) => s + x.score, 0))}`;
  $("pick").hidden = true;
  $("nextBtn").textContent = game.round >= cfg.rounds ? "Sonuçları gör" : "Sonraki tur";
  renderTable(r);
  $("result").hidden = false;
  $("nextBtn").focus({ preventScroll: true });
}

function renderTable(r) {
  const t = $("resultTable");
  t.replaceChildren();
  const head = t.createTHead().insertRow();
  for (const h of ["Ülke", indLabel(current.a), indLabel(current.b)]) {
    const th = document.createElement("th"); th.textContent = h; head.appendChild(th);
  }
  const body = t.createTBody();
  const byId = new Map(current.points.map(p => [p.id, p]));
  for (const { id } of r.byDistance) {
    const p = byId.get(id), tr = body.insertRow();
    if (id === data.focus) tr.className = "focus";
    for (const v of [countryName(id), fmt(p.x), fmt(p.y)]) tr.insertCell().textContent = v;
  }
}

function endGame() {
  const rs = game.results, total = rs.reduce((s, r) => s + r.score, 0);
  game.total = total; game.avg = rs.length ? total / rs.length : 0;
  game.exact = rs.filter(r => r.exact).length;
  game.percentile = beatPercentile(rs.map(r => r.pool), game.avg, cfg.randomPlayers);
  game.tier = tierFor(game.percentile, cfg.tiers);
  game.date = new Date();
  show("end");
  renderCertificate();
}

let certSeq = 0;
async function renderCertificate() {
  const my = ++certSeq;
  const name = $("nameInput").value.trim();
  const rs = game.results, date = game.date;
  const scores = rs.map(r => r.score);
  const id = await certificateId({ country: data.countries[data.focus].iso2, name, scores, date });
  if (my !== certSeq) return;                         // a newer render started in the meantime; drop this one
  const handle = document.querySelector(".x-link span");
  drawCertificate($("certCanvas"), {
    width: cfg.certificate.width, height: cfg.certificate.height,
    kicker: "Dünya Bankası verileriyle",
    title: `${inflect(focusName, "acc")} Tanıma Sertifikası`,
    lead: "Bu belge",
    name: name || "Ad Soyad", nameIsPlaceholder: !name,
    body: `adlı kişinin "${focusName} hangi nokta?" oyununu tamamladığını gösterir.`,
    tierName: game.tier.name,
    tierLine: `Rastgele oynayanların %${inflectNumber(Math.floor(game.percentile), "pacc")} geçti`,
    locale: cfg.locale,
    stats: [
      { value: one.format(game.avg), label: "ortalama puan (100 üzerinden)" },
      { value: `${game.exact} / ${rs.length}`, label: "tam isabet" },
    ],
    dateText: date.toLocaleDateString(cfg.locale, { day: "numeric", month: "long", year: "numeric" }),
    issuer: handle ? `Düzenleyen: ${handle.textContent}` : "",
    idLabel: "Belge no", id,
    note: "Belge numarası sonuçların özetidir; tek başına kimlik doğrulamaz.",
  });
  $("downloadBtn").disabled = !name;
}

function downloadCertificate() {
  $("certCanvas").toBlob(blob => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "turkiye-sertifika.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "image/png");
}

init();
