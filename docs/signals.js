// Settings, indicators, trading rules and backtests. No page code in this file.
const NAMES = {"ADS.DE": "Adidas AG", "AIR.DE": "Airbus SE", "ALV.DE": "Allianz SE", "BAS.DE": "BASF SE", "BAYN.DE": "Bayer AG", "BEI.DE": "Beiersdorf AG", "BMW.DE": "BMW AG", "BNR.DE": "Brenntag SE", "CBK.DE": "Commerzbank AG", "CON.DE": "Continental AG", "DB1.DE": "Deutsche Boerse AG", "DBK.DE": "Deutsche Bank AG", "DHL.DE": "DHL Group", "DTE.DE": "Deutsche Telekom AG", "ENR.DE": "Siemens Energy AG", "EOAN.DE": "E.ON SE", "FME.DE": "Fresenius Medical Care", "FRE.DE": "Fresenius SE", "G1A.DE": "GEA Group AG", "G24.DE": "Scout24 SE", "HEI.DE": "Heidelberg Materials AG", "HEN3.DE": "Henkel AG", "HNR1.DE": "Hannover Rueck SE", "IFX.DE": "Infineon Technologies AG", "MBG.DE": "Mercedes-Benz Group AG", "MRK.DE": "Merck KGaA", "MTX.DE": "MTU Aero Engines AG", "MUV2.DE": "Munich Re", "PAH3.DE": "Porsche Automobil Holding", "QIA.DE": "Qiagen NV", "RHM.DE": "Rheinmetall AG", "RWE.DE": "RWE AG", "SAP.DE": "SAP SE", "SHL.DE": "Siemens Healthineers AG", "SIE.DE": "Siemens AG", "SY1.DE": "Symrise AG", "VNA.DE": "Vonovia SE", "VOW3.DE": "Volkswagen AG", "ZAL.DE": "Zalando SE"};
const COLORS = ['#00d4aa', '#00a8ff', '#ff6b6b', '#ffd166', '#c084fc', '#fb923c', '#34d399', '#60a5fa', '#f472b6', '#a3e635'];
const IND = { SMA_10: '#ffd166', SMA_20: '#fb923c', EMA_12: '#c084fc', EMA_26: '#f472b6', BB: '#60a5fa', MACD: '#34d399', RSI: '#f87171' };
const LABEL = { SMA_10: 'SMA 10', SMA_20: 'SMA 20', EMA_12: 'EMA 12', EMA_26: 'EMA 26', BB: 'Bollinger', MACD: 'MACD', RSI: 'RSI' };
const axis = { gridcolor: 'rgba(255,255,255,0.06)', linecolor: 'rgba(255,255,255,0.1)', tickfont: { color: '#8b9ab3' } };
const LAYOUT = {
  paper_bgcolor: 'transparent', plot_bgcolor: 'transparent', font: { color: '#e2e8f4', size: 11 }, hovermode: 'x unified',
  hoverlabel: { bgcolor: '#1d2535', font: { color: '#e2e8f4', size: 11 } }, legend: { bgcolor: 'transparent', font: { color: '#e2e8f4', size: 10 } },
  xaxis: { ...axis, rangeslider: { visible: false } }, yaxis: axis,
};
const COST = 0.001, WARMUP = 40; // corrected backtest: 0.1 % per trade, first 40 days only feed the indicators
const START = { cash: 5000, initialCash: 5000, holdings: {}, history: [] };
const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 10000) / 10000;
const de = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = (n) => '€ ' + de(n);
const plus = (n) => (n >= 0 ? '+' : '');
const cls = (n) => (n > 0 ? 'chg-positive' : n < 0 ? 'chg-negative' : 'chg-neutral');

// ---- Indicators (same formulas as Python's "ta" package) ----
function sma(x, w) { return x.map((_, i) => { if (i < w - 1) return null; let s = 0; for (let k = i - w + 1; k <= i; k++) s += x[k]; return s / w; }); }
function ewm(x, alpha, min) {
  let v = null, n = 0;
  return x.map((a) => { if (a == null) return null; v = v == null ? a : alpha * a + (1 - alpha) * v; n++; return n >= min ? v : null; });
}
const ema = (x, span) => ewm(x, 2 / (span + 1), span);
const minus = (a, b) => a.map((v, i) => (v == null || b[i] == null ? null : v - b[i]));
function indicators(c) {
  const macd = minus(ema(c, 12), ema(c, 26)), line = ema(macd, 9), mid = sma(c, 20);
  const sd = c.map((_, i) => { if (i < 19) return null; let s = 0; for (let k = i - 19; k <= i; k++) s += (c[k] - mid[i]) ** 2; return Math.sqrt(s / 20); });
  const up = ewm(c.map((v, i) => (i && v > c[i - 1] ? v - c[i - 1] : 0)), 0.1, 10);
  const dn = ewm(c.map((v, i) => (i && v < c[i - 1] ? c[i - 1] - v : 0)), 0.1, 10);
  return {
    SMA_10: sma(c, 10), SMA_20: mid, EMA_12: ema(c, 12), EMA_26: ema(c, 26), MACD: macd, line, diff: minus(macd, line), mid,
    high: mid.map((v, i) => (v == null ? null : v + 2 * sd[i])), low: mid.map((v, i) => (v == null ? null : v - 2 * sd[i])),
    RSI: up.map((u, i) => (u == null ? null : dn[i] === 0 ? 100 : 100 - 100 / (1 + u / dn[i]))),
  };
}
function sampleStd(x) { const v = x.filter((a) => a != null), m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); }

// ---- Original rules: trade at the same close, no costs, narrow RSI and Bollinger windows ----
function originalPnl(s, name) {
  const { c, dates, ind } = s, sig = ['Hold'];
  const near = (a, b, t) => a != null && b != null && Math.abs(a - b) <= Math.max(1e-9 * Math.max(Math.abs(a), Math.abs(b)), t);
  const th = name === 'BB' ? sampleStd(ind.high) * 0.02 : 0, tl = name === 'BB' ? sampleStd(ind.low) * 0.02 : 0;
  for (let i = 1; i < c.length; i++) {
    let v = sig[i - 1];
    if (name === 'BB') { if (near(c[i], ind.high[i] == null ? null : ind.high[i] + th, th)) v = 'Sell'; else if (near(c[i], ind.low[i] == null ? null : ind.low[i] - tl, tl)) v = 'Buy'; }
    else if (name === 'RSI') { if (near(ind.RSI[i], 75, 2)) v = 'Sell'; else if (near(ind.RSI[i], 25, 2)) v = 'Buy'; }
    else { const a = name === 'MACD' ? ind.MACD[i] : c[i], b = name === 'MACD' ? ind.line[i] : ind[name][i]; if (a != null && b != null) { if (a > b) v = 'Buy'; else if (a < b) v = 'Sell'; } }
    sig.push(v);
  }
  const trades = []; let open = null;
  for (let i = 1; i < c.length; i++) {
    if (sig[i] === sig[i - 1]) continue;
    if (sig[i] === 'Buy') open = i;
    else if (sig[i] === 'Sell' && open != null) { trades.push({ bd: dates[open], bp: c[open], sd: dates[i], sp: c[i], profit: c[i] - c[open] }); open = null; }
  }
  return trades;
}

// ---- Corrected rules: real thresholds, trade at the next open, pay costs ----
function correctedPosition(s, name) {
  const { c, ind } = s; let p = 0;
  return c.map((v, i) => {
    if (name === 'BB') { if (ind.low[i] != null) { if (v > ind.high[i]) p = 0; else if (v < ind.low[i]) p = 1; } return p; }
    if (name === 'RSI') { if (ind.RSI[i] != null) { if (ind.RSI[i] > 75) p = 0; else if (ind.RSI[i] < 25) p = 1; } return p; }
    const a = name === 'MACD' ? ind.MACD[i] : v, b = name === 'MACD' ? ind.line[i] : ind[name][i];
    return a != null && b != null && a > b ? 1 : 0;
  });
}
const net = (b, s) => s * (1 - COST) - b * (1 + COST);
function correctedPnl(s, name) {
  const pos = correctedPosition(s, name), n = s.c.length, trades = []; let e = null;
  for (let i = WARMUP; i < n - 1; i++) {
    if (pos[i] && e == null) e = i + 1;
    else if (!pos[i] && e != null) { trades.push({ bd: s.dates[e], bp: s.o[e], sd: s.dates[i + 1], sp: s.o[i + 1], profit: net(s.o[e], s.o[i + 1]) }); e = null; }
  }
  if (e != null) trades.push({ bd: s.dates[e], bp: s.o[e], sd: s.dates[n - 1], sp: s.c[n - 1], profit: net(s.o[e], s.c[n - 1]) });
  return trades;
}
const holdPnl = (s) => net(s.o[WARMUP + 1], s.c[s.c.length - 1]);

// ---- Signals board: how many of the seven rules say "be in the stock" ----
const RULES = ['SMA_10', 'SMA_20', 'EMA_12', 'EMA_26', 'MACD', 'BB', 'RSI'];
const BUY_AT = 5, SELL_AT = 2; // chosen beforehand, not tuned
function board(s) {
  const n = s.c.length, pos = Object.fromEntries(RULES.map((k) => [k, correctedPosition(s, k)]));
  const votes = s.c.map((_, i) => RULES.reduce((a, k) => a + pos[k][i], 0));
  const kind = (v) => (v >= BUY_AT ? 'buy' : v <= SELL_AT ? 'sell' : 'none');
  const age = (test) => { let d = 0; while (n - 2 - d >= WARMUP && test(n - 2 - d)) d++; return d + 1; };
  const last = n - 1, k = kind(votes[last]), since = age((i) => kind(votes[i]) === k);
  // Track record: in at 5 votes or more, out at 2 or fewer, traded at the next open with costs.
  let p = 0, held = 0, wealth = 1; const curve = [];
  for (let i = WARMUP; i < n - 1; i++) {
    p = votes[i] >= BUY_AT ? 1 : votes[i] <= SELL_AT ? 0 : p;
    const was = held; held = p;
    if (held !== was) wealth *= 1 - COST;
    const end = i + 2 < n ? s.o[i + 2] : s.c[n - 1];
    if (held) wealth *= end / s.o[i + 1];
    curve.push(wealth);
  }
  return { kind: k, votes: votes[last], since, sinceDate: s.dates[n - since], pos, rule: wealth - 1, hold: (s.c[n - 1] / s.o[WARMUP + 1]) * (1 - COST) - 1, bars: n - 1 - WARMUP, curve };
}
// ---- News weight: how much recent news counts next to the seven chart rules ----
const NEWS_DAYS = 7; // older news no longer counts
const WEIGHTS = { charts: 0, equal: 0.5, news: 0.7 };
// -1 to +1. An item counts 1 point, or 2 if it can change profit, debt or business for years. 3 points are the maximum.
function newsScore(items, now) {
  const used = items.filter((a) => a.tone !== 'neutral' && (now - new Date(a.date)) / 864e5 <= NEWS_DAYS + 1);
  if (!used.length) return null; // neutral news or none: only the charts count
  const points = used.reduce((sum, a) => sum + (a.tone === 'positive' ? 1 : -1) * (a.impact === 2 ? 2 : 1), 0);
  return Math.max(-1, Math.min(1, points / 3));
}
function combine(votes, news, weight) {
  const charts = (votes / RULES.length) * 2 - 1, total = news == null ? charts : (1 - weight) * charts + weight * news;
  return { charts, total, kind: total >= 0.4 ? 'buy' : total <= -0.4 ? 'sell' : 'none' }; // same limits as 5 and 2 of 7 rules
}
function reasons(s, b) {
  const i = s.c.length - 1, d = s.ind, c = s.c[i], up = RULES.slice(0, 4).filter((k) => b.pos[k][i]).length, gap = (c / d.SMA_20[i] - 1) * 100;
  const start = (k) => { let j = i; while (j > WARMUP && b.pos[k][j - 1] === b.pos[k][i]) j--; return s.dates[j]; };
  const out = [];
  out.push({ good: up >= 2, text: `Above ${up} of 4 moving averages (${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(1)}% vs SMA 20)` });
  out.push({ good: !!b.pos.MACD[i], text: `MACD ${b.pos.MACD[i] ? 'above' : 'below'} its signal line since ${start('MACD')}` });
  out.push({ good: !!b.pos.BB[i], text: b.pos.BB[i] ? `Bollinger: fell below the lower band on ${start('BB')}, no exit yet` : 'Bollinger: no buy signal open' });
  out.push({ good: !!b.pos.RSI[i], text: `RSI ${d.RSI[i].toFixed(0)}` + (d.RSI[i] > 75 ? ', overbought' : d.RSI[i] < 25 ? ', oversold' : b.pos.RSI[i] ? `, buy signal from ${start('RSI')} still open` : ', no buy signal open') });
  return out;
}
function pearson(a, b) {
  const n = a.length; let sa = 0, sb = 0; for (let i = 0; i < n; i++) { sa += a[i]; sb += b[i]; }
  const ma = sa / n, mb = sb / n; let x = 0, y = 0, z = 0;
  for (let i = 0; i < n; i++) { const p = a[i] - ma, q = b[i] - mb; x += p * q; y += p * p; z += q * q; }
  return x / Math.sqrt(y * z);
}
function prepare(raw) {
  const without = (dates, drop) => { const d = new Set(drop); return dates.map((x, i) => (d.has(x) ? -1 : i)).filter((i) => i >= 0); };
  const take = (a, k) => k.map((i) => a[i]);
  // Continental: prices before 2025-09-10 use another adjustment basis; the real move that day was 56.54 -> 55.36.
  const mend = (dates, p) => { const j = dates.indexOf('2025-09-10'); return p[j] / (55.36 / 56.54) / p[j - 1]; };
  const kc = without(raw.close.dates, raw.close.drop), kh = without(raw.hist.dates, raw.hist.drop);
  const good = { cd: take(raw.close.dates, kc), cp: {}, hd: take(raw.hist.dates, kh), hp: {} };
  for (const t of Object.keys(raw.close.p)) {
    good.cp[t] = take(raw.close.p[t], kc);
    good.hp[t] = Object.fromEntries(['o', 'h', 'l', 'c'].map((f) => [f, take(raw.hist.p[t][f], kh)]));
  }
  const f = mend(good.cd, good.cp['CON.DE']), g = mend(good.hd, good.hp['CON.DE'].c);
  good.cp['CON.DE'] = good.cp['CON.DE'].map((v, i) => (good.cd[i] < '2025-09-10' ? v * f : v));
  for (const k of ['o', 'h', 'l', 'c']) good.hp['CON.DE'][k] = good.hp['CON.DE'][k].map((v, i) => (good.hd[i] < '2025-09-10' ? v * g : v));
  const old = { cd: raw.close.dates, cp: raw.close.p, hd: raw.hist.dates, hp: {} };
  // The original read Open, High, Low, Close as Close, High, Low, Open.
  for (const t of Object.keys(raw.hist.p)) { const p = raw.hist.p[t]; old.hp[t] = { o: p.c, h: p.h, l: p.l, c: p.o }; }
  return { saved: good, original: old };
}
function stockSeries(set, t) { const p = set.hp[t]; return { dates: set.hd, ...p, ind: indicators(p.c) }; }
function correlations(set, mode, t, period) {
  if (!set.cp[t]) return [];
  const last = set.cd[set.cd.length - 1], d = new Date(last + 'T00:00:00Z');
  if (period === 'one_year') d.setUTCFullYear(d.getUTCFullYear() - 1);
  if (period === 'one_month') d.setUTCMonth(d.getUTCMonth() - 1);
  let from = period === 'all_time' ? 0 : set.cd.findIndex((x) => x >= d.toISOString().slice(0, 10));
  const get = (k) => { const p = set.cp[k].slice(from); return mode === 'original' ? p : p.slice(1).map((v, i) => v / p[i] - 1); };
  const me = get(t);
  return Object.keys(set.cp).filter((k) => k !== t).map((k) => ({ ticker: k, r: pearson(me, get(k)) })).sort((a, b) => b.r - a.r).slice(0, 5);
}

