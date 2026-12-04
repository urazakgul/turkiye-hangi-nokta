// Pure computation module: no DOM, no fixed thresholds. Every decision derives from the data itself.

// Percentile rank (0..1). Ties get the average rank; n=1 gives 0.5.
export function percentileRanks(values) {
  const n = values.length;
  if (n === 1) return [0.5];
  const order = values.map((v, i) => i).sort((a, b) => values[a] - values[b]);
  const rank = new Array(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && values[order[j + 1]] === values[order[i]]) j++;
    const avg = (i + j) / 2;
    for (let k = i; k <= j; k++) rank[order[k]] = avg / (n - 1);
    i = j + 1;
  }
  return rank;
}

export function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * points: [{id, x, y}] (raw values), focusId: the focus country's id, guessId: the chosen point.
 *
 * 1) Each axis becomes a percentile rank, so units and distributions stop mattering.
 * 2) d = Euclidean distance between the chosen point and the focus point (in rank space).
 * 3) D = median distance from the focus point to all other points (the typical error of a random guess).
 * 4) score = 100 * max(0, 1 - d / D)
 *    A perfect hit scores 100 and a typical random guess about 0. Each chart is normalized by its own scale.
 */
export function scoreGuess(points, focusId, guessId) {
  const px = percentileRanks(points.map(p => p.x));
  const py = percentileRanks(points.map(p => p.y));
  const at = new Map(points.map((p, i) => [p.id, i]));
  const f = at.get(focusId);
  const dist = i => Math.hypot(px[i] - px[f], py[i] - py[f]);

  const others = points.map((p, i) => i).filter(i => i !== f);
  const D = median(others.map(dist));
  const g = at.get(guessId);
  const d = dist(g);

  let score;
  if (g === f) score = 100;
  else if (D === 0) score = 0;
  else score = 100 * Math.max(0, 1 - d / D);

  // rank of the chosen point by distance to the focus point (0 = exact hit)
  const closerCount = others.filter(i => i !== g && dist(i) < d).length;
  const nearestRank = g === f ? 0 : closerCount + 1;

  const byDistance = points
    .map((p, i) => ({ id: p.id, d: dist(i) }))
    .sort((a, b) => a.d - b.d);

  return { score, d, D, nearestRank, byDistance, px, py, n: points.length };
}

/**
 * Score of clicking each non-focus point in this chart (same formula as scoreGuess).
 * These are all the scores a random click can get, each equally likely.
 */
export function otherScores(points, focusId) {
  const px = percentileRanks(points.map(p => p.x));
  const py = percentileRanks(points.map(p => p.y));
  const f = points.findIndex(p => p.id === focusId);
  const d = points.map((p, i) => Math.hypot(px[i] - px[f], py[i] - py[f]));
  const others = points.map((p, i) => i).filter(i => i !== f);
  const D = median(others.map(i => d[i]));
  return others.map(i => (D === 0 ? 0 : 100 * Math.max(0, 1 - d[i] / D)));
}

/**
 * Percentage (0..100) of simulated random players that the player's average beats on the same charts.
 * roundScores: otherScores(...) for each round. Each simulated player picks one point per round with equal probability.
 * Equal averages count as half.
 */
export function beatPercentile(roundScores, avg, sims, rnd = Math.random) {
  if (!roundScores.length || !sims) return 0;
  let beaten = 0;
  for (let i = 0; i < sims; i++) {
    let sum = 0;
    for (const sc of roundScores) sum += sc[Math.floor(rnd() * sc.length)];
    const a = sum / roundScores.length;
    if (a < avg - 1e-9) beaten++; else if (Math.abs(a - avg) <= 1e-9) beaten += 0.5;
  }
  return (100 * beaten) / sims;
}

// Percentile -> tier: the highest tier whose threshold is reached. tiers: [{from, name}] from the config.
export function tierFor(percentile, tiers) {
  let hit = tiers[0];
  for (const t of tiers) if (percentile >= t.from && t.from >= hit.from) hit = t;
  return hit;
}

export function niceTicks(lo, hi, target = 6) {
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo;
  const raw = span / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}

// Log axis ticks (only when the user turns log on): exactly equally spaced on screen, with round values.
//  - Sparse: decades (1, 10, 100 ...) or every 2nd-3rd decade
//  - Medium: x4 (1, 4, 16, 64 ...) and x2 (1, 2, 4, 8 ...), anchored at the nearest decade below or above the range
// The ratio is chosen automatically from the width (starts sparse; best ratio that gives at least 4 ticks without exceeding the target).
export function logTicks(lo, hi, target = 6) {
  const decade = e => {
    const out = [];
    for (let k = Math.ceil(Math.log10(lo) / e - 1e-9); k * e <= Math.log10(hi) + 1e-9; k++) out.push(Math.pow(10, k * e));
    return out;
  };
  const ratio = r => {
    const seq = base => {
      const out = [];
      for (let j = Math.ceil(Math.log(lo / base) / Math.log(r) - 1e-9); base * Math.pow(r, j) <= hi * (1 + 1e-9); j++) out.push(base * Math.pow(r, j));
      return out;
    };
    const down = seq(Math.pow(10, Math.floor(Math.log10(lo) + 1e-9)));
    const up = seq(Math.pow(10, Math.ceil(Math.log10(lo) - 1e-9)));
    return up.length >= down.length ? up : down;
  };
  const families = [10, 8, 6, 5, 4, 3, 2, 1].map(e => () => decade(e)).concat([() => ratio(4), () => ratio(2)]);
  const want = Math.min(4, target);
  let best = [];
  for (const f of families) {
    const t = f();
    if (t.length > target) break;
    if (t.length > best.length) best = t;
    if (t.length >= want) break;
  }
  return best.length >= 2 ? best : niceTicks(lo, hi, target);   // linear fallback for very narrow ranges
}

// Random pair selection. Pairs already seen in the session never come again (unordered pair).
// sameYear=true: both indicators come from the same latest year of the focus country. Years are weighted by
// their pair count (n*(n-1)/2), so every possible pair is equally likely and sparse years do not stand out.
export function pickPair(indicators, focus, seen, { attempts, minPoints, sameYear = false, rnd = Math.random }) {
  const codes = Object.keys(indicators);
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  let draw;
  if (sameYear) {
    const byYear = new Map();
    for (const c of codes) {
      const y = indicators[c].year;
      if (!byYear.has(y)) byYear.set(y, []);
      byYear.get(y).push(c);
    }
    const groups = [...byYear.values()].filter(g => g.length > 1);
    const cum = []; let total = 0;
    for (const g of groups) { total += (g.length * (g.length - 1)) / 2; cum.push(total); }
    if (!total) return null;
    draw = () => {
      const r = rnd() * total;
      const g = groups[cum.findIndex(c => r < c)];
      const i = Math.floor(rnd() * g.length);
      let j = Math.floor(rnd() * (g.length - 1)); if (j >= i) j++;
      return [g[i], g[j]];
    };
  } else {
    draw = () => [codes[Math.floor(rnd() * codes.length)], codes[Math.floor(rnd() * codes.length)]];
  }
  for (let tries = 0; tries < attempts; tries++) {
    const [a, b] = draw();
    if (a === b || seen.has(key(a, b))) continue;
    const va = indicators[a].v, vb = indicators[b].v;
    const ids = Object.keys(va).filter(c => c in vb);
    if (ids.length < minPoints || !ids.includes(focus)) continue;   // the focus country and enough points are required
    return { a, b, ids, key: key(a, b) };
  }
  return null;
}
