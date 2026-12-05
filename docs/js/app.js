import { pickPair, scoreGuess, tierFor } from "./scoring.js";
import { createChart, fmtLong as fmt, setLocale } from "./chart.js";
import { inflect } from "./turkish.js";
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
  for (let i = 0; i < 16; i++) {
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
// ---- Indicator name translation ----
// Turkish names come from a prepared file (cfg.translationsUrl: English name -> Turkish), the same on every device.
// A name missing from the file stays in English. The option stays hidden when the file cannot be loaded.
let caps = null, translateOn = false, dict = {};
const targetLang = () => new Intl.Locale(cfg.locale).language;

// Translated name when the option is on and the file has it; null otherwise.
const trName = code => (translateOn && dict[data.indicators[code].name]) || null;
// Indicator label for captions and the table: translated name (or the original) plus the year.
const capLabel = code => (trName(code) ? `${trName(code)} (${data.indicators[code].year})` : indLabel(code));

function showCaps() {
  if (!caps) return;
  for (const ax of ["x", "y"]) {
    const el = $("cap" + ax.toUpperCase());
    el.lang = trName(caps[ax]) ? targetLang() : cfg.sourceLanguage;
    el.textContent = capLabel(caps[ax]);
    el.title = indLabel(caps[ax]);                      // the tooltip keeps the original name
  }
}

async function setupTranslation() {
  try {
    const r = await fetch(cfg.translationsUrl);
    if (!r.ok) return;
    dict = await r.json();
  } catch { return; }
  $("trToggle").hidden = false;
  fitStart();
  $("trCheck").addEventListener("change", e => { translateOn = e.target.checked; showCaps(); });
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

// Each tier covers its own lower bound up to the next tier's lower bound; the last one runs to the top of the 0-100 score scale.
function tierRanges() {
  const sorted = [...cfg.tiers].sort((a, b) => a.from - b.from);
  return sorted.map((t, i) => ({ name: t.name, text: `${t.from}-${i + 1 < sorted.length ? sorted[i + 1].from : 100}` }));
}

// ---- Methodology dialog: how the tier ranges were set ----
// All numbers come from the simulation file (scripts/simulate_players.mjs) and from the tier config, never typed by hand.
async function setupMethod() {
  let sim;
  try { const r = await fetch(cfg.simulationUrl); if (!r.ok) return; sim = await r.json(); } catch { return; }
  const dot = t => t.replace(",", ".");                 // methodology shows decimals with a point
  const nf = { format: v => dot(new Intl.NumberFormat(cfg.locale, { maximumSignificantDigits: 2 }).format(v)) };
  const f1 = v => one.format(v);
  const atLeast = t => {                                   // share (%) of blind players averaging at least t; whole scores are stored
    if (t >= 100) return 0;
    const lo = Math.floor(t), hi = Math.ceil(t), a = sim.atLeast[lo], b = sim.atLeast[hi];
    return a + (b - a) * (t - lo);
  };
  const ranges = tierRanges(), sorted = [...cfg.tiers].sort((a, b) => a.from - b.from);
  const body = $("methodBody");
  const add = (tag, text) => { const e = document.createElement(tag); e.textContent = text; body.appendChild(e); return e; };
  const list = items => {
    const ul = document.createElement("ul");
    for (const t of items) { const li = document.createElement("li"); li.textContent = t; ul.appendChild(li); }
    body.appendChild(ul);
  };
  const gen = inflect(focusName, "gen");
  const players = sim.players % 1000 === 0 ? `${sim.players / 1000} bin` : sim.players.toLocaleString(cfg.locale);

  add("h4", "Ortalama puan neden tek başına yetmez?");
  add("p", `Her turda 0 ila 100 arasında bir puan alırsın. 20 turun ortalaması düşük görünebilir. Gözü kapalı tıklayan biri bile ortalama ${f1(sim.mean)} puan alır. Bir ortalamanın iyi mi kötü mü olduğunu anlamak için şansla ne kadar puan gelebileceğini bilmek gerekir.`);

  add("h4", "Nasıl ölçtük?");
  list([
    `Oyunu bilgisayarla ${players} kez oynattık.`,
    `Her sanal oyuncu gerçek oyundaki kurallarla kendi ${sim.rounds} sorusunu rastgele aldı.`,
    `Her turda grafikteki tüm noktalardan (${focusName} dahil) birini rastgele seçti, yani tamamen şansla oynadı.`,
    `Puanlar oyundaki formülle hesaplandı ve ${sim.rounds} turun ortalaması alındı.`,
  ]);

  add("h4", "Ne çıktı?");
  add("p", `Rastgele oynayanların ortalamaları ${f1(sim.mean)} civarında toplandı (standart sapma ${f1(sim.sd)}). Yarısı ${f1(sim.percentiles[50])} puanın, %90'ı ${f1(sim.percentiles[90])} puanın, %99'u ${f1(sim.percentiles[99])} puanın altında kaldı.`);

  add("h4", "Aralıklar ve rastgele oynayanlardaki payları");
  const table = document.createElement("table");
  const head = table.createTHead().insertRow();
  for (const h of ["Unvan", "Ortalama puan", "Rastgele oynayanların payı"]) { const th = document.createElement("th"); th.textContent = h; head.appendChild(th); }
  const tb = table.createTBody();
  ranges.forEach((r, i) => {
    const share = atLeast(sorted[i].from) - (i + 1 < sorted.length ? atLeast(sorted[i + 1].from) : 0);
    const tr = tb.insertRow();
    for (const v of [r.name, r.text, `%${nf.format(share)}`]) tr.insertCell().textContent = v;
  });
  const wrap = document.createElement("div"); wrap.className = "table-wrap"; wrap.appendChild(table); body.appendChild(wrap);
  const top = ranges[ranges.length - 1];
  add("p", `Aralıkları, rastgele oynayanlardan giderek daha az kişinin ulaşabildiği yerlere koyduk. En üst unvana (${top.name}) rastgele oynayanların yalnızca %${nf.format(atLeast(sorted[sorted.length - 1].from))} kadarı ulaşıyor.`);

  add("h4", "Puan nasıl hesaplanıyor?");
  add("p", `Her eksendeki değerler, o grafikteki noktalar arasında sıra yüzdeliğine çevrilir; böylece birim ve ölçek önemsizleşir. Seçtiğin nokta ile ${focusName} arasındaki uzaklık (d), ${gen} diğer tüm noktalara olan uzaklıklarının medyanıyla (D) kıyaslanır. Puan = 100 × (1 − d / D) olur. Tam isabet 100 puan verir, tipik bir rastgele seçim yaklaşık 0.`);

  add("h4", "Sınırlar");
  list([
    "Bu bir şans ölçüsü. Gerçek oyuncuların dağılımını henüz bilmiyoruz; aralıklar gerçek oyun verisi geldikçe değişebilir.",
    "Unvan, şansın ötesinde bir başarıyı gösterir ama bilginin kesin kanıtı değildir.",
  ]);

  $("methodLink").hidden = false;
  fitStart();                                          // the button changes the start screen height
  $("methodBtn").onclick = () => $("methodDialog").showModal();
  $("closeMethod").onclick = () => $("methodDialog").close();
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
  const oneFmt = new Intl.NumberFormat(cfg.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  one = { format: v => oneFmt.format(v).replace(",", ".") };   // scores are written with a decimal point
  try { regionNames = new Intl.DisplayNames([cfg.locale], { type: "region" }); } catch { regionNames = null; }
  focusName = countryName(data.focus);
  fillFocusTokens(focusName);
  $("nameInput").maxLength = cfg.nameMaxLength;
  $("ruleRounds").textContent = `Oyun ${cfg.rounds} tur sürer.`;
  // No-break space and no-break hyphen keep each "Name (20-25)" entry on one line.
  const nb = t => `${t.name} (${t.text})`.replace(/ /g, " ").replace(/(\d)-(\d)/, "$1‑$2");
  $("ruleTiersText").textContent = `Unvanlar (ortalama puana göre): ${tierRanges().map(nb).join(", ")}.`;
  seen = loadSeen();
  chart = createChart($("chartHost"), { onSelect, tooltipText, tickSpacing: cfg.tickSpacing, resetLabel: "Uzaklaştır" });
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
  const rd = $("restartDialog");
  $("restartBtn").onclick = () => rd.showModal();
  rd.addEventListener("close", () => { if (rd.returnValue === "ok") show("start"); rd.returnValue = ""; });
  $("nameInput").addEventListener("input", renderCertificate);
  $("downloadBtn").onclick = downloadCertificate;
  setupTranslation();
  setupMethod();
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
  game.results.push({ score: r.score, exact: guessId === data.focus, n: r.n });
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
  for (const h of [{ text: "Ülke" }, { code: current.a }, { code: current.b }]) {
    const th = document.createElement("th");
    th.textContent = h.code ? capLabel(h.code) : h.text;
    if (h.code) { th.lang = trName(h.code) ? targetLang() : cfg.sourceLanguage; th.title = indLabel(h.code); }
    head.appendChild(th);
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
  game.avg = Math.round(game.avg * 10) / 10;          // the tier uses the same one-decimal value the certificate prints
  game.tier = tierFor(game.avg, cfg.tiers);
  game.range = tierRanges().find(t => t.name === game.tier.name).text;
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
    body: `adlı katılımcının "${focusName} hangi nokta?" oyununu tamamladığını gösterir.`,
    tierName: game.tier.name,
    tierLine: `Ortalama puan aralığı: ${game.range}`,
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
