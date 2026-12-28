// The page: loads the data, prepares what is shown, draws the charts and runs the simulation.

// Written twice a day by the "Update prices" job on GitHub (branch "live-data").
const LIVE_PRICES = 'https://raw.githubusercontent.com/IreneMathews98/Dax-40-Signal-Study/live-data/market.json';

// Small base class: setState() stores a change, then the page is drawn again.
class Page {
  constructor() { this.shown = Vue.shallowRef({}); }
  start() { this.shown.value = this.renderVals(); }
  setState(change) {
    this.state = { ...this.state, ...change };
    this.shown.value = this.renderVals();
    Vue.nextTick(() => this.draw());
  }
}

class Study extends Page {
  constructor() {
    super();
    this.state = { data: null, error: false, page: 'home', mode: 'corrected', period: '6m', compared: [], sort: 'ticker', q: '', filter: 'all', weight: 'equal', ticker: 'SIE.DE', type: 'line', speriod: '1y', on: {}, pnlInd: 'SMA_10', ran: null, range: null, corrPeriod: 'all_time', tradeT: 'ADS.DE', shares: '', msg: null, port: START, asking: false };
    this.el = {}; this.drawn = {}; this.memo = {}; this.refs_ = {};
    for (const k of ['compare', 'price', 'macd', 'rsi', 'signal', 'cum', 'corr']) this.refs_[k] = (el) => { if (el) { this.el[k] = el; } else { if (this.el[k] && window.Plotly) window.Plotly.purge(this.el[k]); delete this.el[k]; delete this.drawn[k]; } };
    this.refCmp = (el) => { if (el === this.cmp) return; this.cmp = el; if (el) for (const o of el.options) o.selected = this.state.compared.includes(o.value); };
  }
  async load() {
    try {
      const raw = await (await fetch('data/history.json')).json();
      let port = raw.portfolio;
      try { const s = localStorage.getItem('dax-portfolio'); if (s) port = JSON.parse(s); } catch (e) {}
      const read = async (f) => { try { const r = await fetch(f, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
      const [m, news] = await Promise.all([read(LIVE_PRICES), read('data/news.json')]);
      const base = prepare(raw), live = m && m.updated ? { cd: m.dates, hd: m.dates, hp: m.p, cp: Object.fromEntries(Object.entries(m.p).map(([t, p]) => [t, p.c])) } : null;
      const age = (Date.now() - new Date(live ? m.dates[m.dates.length - 1] : base.saved.hd[base.saved.hd.length - 1])) / 864e5;
      this.setState({ data: { ...base, corrected: live || base.saved, live: !!live, fresh: age < 6, priceTime: live ? m.updated : null, news: raw.news, latest: news || { updated: null, items: [] } }, port });
    } catch (e) { this.setState({ error: true }); }
  }
  cached(key, make) { if (!(key in this.memo)) this.memo[key] = make(); return this.memo[key]; }
  set() { return this.state.data[this.state.mode]; }
  series(mode, t) { return this.cached('s' + mode + t, () => stockSeries(this.state.data[mode].hp[t] ? this.state.data[mode] : this.state.data.saved, t)); }
  trades(mode, t, ind) { return this.cached('t' + mode + t + ind, () => (mode === 'original' ? originalPnl : correctedPnl)(this.series(mode, t), ind)); }
  corr() { const { mode, ticker, corrPeriod } = this.state; return this.cached('c' + mode + ticker + corrPeriod, () => correlations(this.set(), mode, ticker, corrPeriod)); }
  shownTrades() { const { mode, ticker, ran, range } = this.state, all = this.trades(mode, ticker, ran); return range ? all.filter((t) => t.bd >= range[0] && t.sd <= range[1]) : all; }
  openStock(t) { this.setState({ page: 'study', ticker: t, ran: null, range: null }); window.scrollTo(0, 0); }

  // ---- Charts ----
  plot(k, key, traces, layout, after) {
    const el = this.el[k];
    if (!el || !window.Plotly || this.drawn[k] === key) return;
    this.drawn[k] = key;
    // Plotly writes into the layout it is given, so every chart gets its own copy.
    window.Plotly.react(el, traces, JSON.parse(JSON.stringify({ ...LAYOUT, ...layout })), { responsive: true, displayModeBar: false }).then(() => { if (after && !el.dataset.wired) { el.dataset.wired = '1'; after(el); } });
  }
  from(dates, period) {
    if (period === 'all') return 0;
    const days = { '1m': 30, '3m': 90, '6m': 180, '1y': 365 }[period];
    const cut = new Date(new Date(dates[dates.length - 1]) - days * 864e5);
    return Math.max(0, dates.findIndex((d) => new Date(d) >= cut));
  }
  crosshair(k) {
    const base = (id) => (id === 'rsi' ? this.rsiShapes : []);
    return (el) => {
      const move = (x) => { for (const id of ['price', 'macd', 'rsi']) if (id !== k && this.el[id] && this.el[id]._fullLayout) window.Plotly.relayout(this.el[id], { shapes: x ? [...base(id), { type: 'line', xref: 'x', yref: 'paper', x0: x, x1: x, y0: 0, y1: 1, line: { color: 'rgba(255,255,255,0.28)', width: 1, dash: 'dot' } }] : base(id) }); };
      el.on('plotly_hover', (e) => e.points && e.points[0] && move(e.points[0].x));
      el.on('plotly_unhover', () => move(null));
    };
  }
  draw() {
    const s = this.state; if (!s.data) return;
    const line = (x, y, name, color, width, extra) => ({ type: 'scatter', mode: 'lines', x, y, name, line: { color, width: width || 2, ...(extra || {}) } });
    const set = this.set();
    if (s.page === 'home' && s.compared.length) {
      const a = this.from(set.cd, s.period), x = set.cd.slice(a);
      this.plot('compare', [s.mode, s.period, s.compared].join(), s.compared.filter((t) => set.cp[t]).map((t, i) => { const p = set.cp[t].slice(a); return { ...line(x, p.map((v) => (v / p[0] - 1) * 100), t, COLORS[i % 10]), hovertemplate: '%{y:+.2f}%' }; }),
        { margin: { t: 10, b: 40, l: 65, r: 20 }, showlegend: true, yaxis: { ...axis, ticksuffix: '%', zeroline: true, zerolinecolor: 'rgba(255,255,255,0.15)' } });
    }
    if (s.page !== 'study') return;
    const d = this.series(s.mode, s.ticker), a = this.from(d.dates, s.speriod), x = d.dates.slice(a), cut = (v) => v.slice(a), base = [s.mode, s.ticker, s.speriod].join();
    const tr = s.type === 'candlestick'
      ? [{ type: 'candlestick', x, open: cut(d.o), high: cut(d.h), low: cut(d.l), close: cut(d.c), name: s.ticker, showlegend: false, increasing: { line: { color: '#22c55e' }, fillcolor: 'rgba(34,197,94,.3)' }, decreasing: { line: { color: '#ef4444' }, fillcolor: 'rgba(239,68,68,.3)' } }]
      : [line(x, cut(d.c), s.ticker, '#00d4aa')];
    for (const k of ['SMA_10', 'SMA_20', 'EMA_12', 'EMA_26']) if (s.on[k]) tr.push(line(x, cut(d.ind[k]), LABEL[k], IND[k], 1.5, { dash: k[0] === 'S' ? 'dot' : 'dash' }));
    if (s.on.BB) tr.push({ ...line(x, cut(d.ind.high), 'BB Upper', IND.BB, 1, { dash: 'dot' }), showlegend: false }, { ...line(x, cut(d.ind.low), 'BB Lower', IND.BB, 1, { dash: 'dot' }), fill: 'tonexty', fillcolor: 'rgba(96,165,250,0.06)', showlegend: false }, line(x, cut(d.ind.mid), 'BB Mid', IND.BB, 1));
    this.plot('price', base + s.type + JSON.stringify(s.on), tr, { margin: { t: 10, b: 40, l: 65, r: 20 }, showlegend: Object.values(s.on).some(Boolean) }, this.crosshair('price'));
    const h = cut(d.ind.diff);
    this.plot('macd', base, [{ type: 'bar', x, y: h, name: 'Histogram', showlegend: false, marker: { color: h.map((v) => (v >= 0 ? 'rgba(34,197,94,0.7)' : 'rgba(239,68,68,0.7)')) } }, line(x, cut(d.ind.MACD), 'MACD', '#34d399', 1.5), line(x, cut(d.ind.line), 'Signal', '#f87171', 1.5)], { margin: { t: 5, b: 35, l: 65, r: 20 }, showlegend: true, barmode: 'overlay' }, this.crosshair('macd'));
    // Shade the levels each version really trades on: the original drew 70/30 but used 75/25.
    const hi = s.mode === 'original' ? 70 : 75, lo = 100 - hi, band = (y0, y1, c) => ({ type: 'rect', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0, y1, fillcolor: c, line: { width: 0 } });
    this.rsiShapes = [band(hi, 100, 'rgba(239,68,68,0.06)'), band(0, lo, 'rgba(34,197,94,0.06)')];
    this.plot('rsi', base, [{ ...line(x, cut(d.ind.RSI), 'RSI', '#f87171', 1.5), fill: 'tozeroy', fillcolor: 'rgba(248,113,113,0.08)' }, line(x, x.map(() => hi), 'Overbought', '#ef4444', 1, { dash: 'dot' }), line(x, x.map(() => lo), 'Oversold', '#22c55e', 1, { dash: 'dot' })], { margin: { t: 5, b: 35, l: 65, r: 20 }, showlegend: false, yaxis: { ...axis, range: [0, 100] }, shapes: this.rsiShapes }, this.crosshair('rsi'));
    if (s.ran) {
      const all = this.trades(s.mode, s.ticker, s.ran), key = [s.mode, s.ticker, s.ran].join();
      const mark = (xs, ys, name, symbol, color) => ({ type: 'scatter', mode: 'markers', x: xs, y: ys, name, marker: { symbol, size: 10, color } });
      this.plot('signal', key, [{ ...line(d.dates, d.c, s.ticker, '#00d4aa', 1.5), showlegend: false }, mark(all.map((t) => t.bd), all.map((t) => t.bp), 'Buy', 'triangle-up', '#22c55e'), mark(all.map((t) => t.sd), all.map((t) => t.sp), 'Sell', 'triangle-down', '#ef4444')],
        { margin: { t: 36, b: 60, l: 65, r: 20 }, uirevision: key, showlegend: true, title: { text: LABEL[s.ran] + ': drag the slider below to filter by date', font: { color: '#8b9ab3', size: 12 }, x: 0.01 }, xaxis: { ...axis, rangeslider: { visible: true, thickness: 0.07, bgcolor: 'rgba(255,255,255,0.03)' } } },
        (el) => el.on('plotly_relayout', (e) => {
          if (e['xaxis.autorange'] === true) { this.setState({ range: null }); return; }
          const r = e['xaxis.range'] || (e['xaxis.range[0]'] && [e['xaxis.range[0]'], e['xaxis.range[1]']]);
          if (r) this.setState({ range: r.map((v) => String(v).slice(0, 10)) });
        }));
      const shown = this.shownTrades(); let sum = 0; const y = shown.map((t) => r2((sum += t.profit)));
      this.plot('cum', key + (s.range || ''), [{ type: 'scatter', mode: 'lines+markers', x: shown.map((t) => t.sd), y, name: 'Cumulative PnL', line: { color: '#00d4aa', width: 2 }, marker: { color: y.map((v) => (v >= 0 ? '#22c55e' : '#ef4444')), size: 5 }, fill: 'tozeroy', fillcolor: 'rgba(0,212,170,0.08)', hovertemplate: 'PnL: <b>%{y:+.2f}</b><extra></extra>' }],
        { margin: { t: 36, b: 35, l: 65, r: 20 }, showlegend: false, title: { text: 'Cumulative PnL (points)', font: { color: '#8b9ab3', size: 12 }, x: 0.01 }, yaxis: { ...axis, zeroline: true, zerolinecolor: 'rgba(255,255,255,0.2)' } });
    }
    this.plot('corr', [s.mode, s.ticker, s.corrPeriod].join(), [s.ticker, ...this.corr().map((c) => c.ticker)].filter((t) => set.cp[t]).map((t, i) => { const p = set.cp[t]; return line(set.cd, p.map((v) => (v / p[0] - 1) * 100), t, COLORS[i], i ? 1.5 : 2); }), { margin: { t: 10, b: 35, l: 65, r: 10 }, showlegend: true, yaxis: { ...axis, ticksuffix: '%' } });
  }

  newsRows(items) { return items.map((a) => ({ text: a.text, date: a.date, source: a.source, url: a.url, who: a.tickers.length ? a.tickers.map((t) => NAMES[t]).join(', ') : 'Market', label: a.tone[0].toUpperCase() + a.tone.slice(1), badge: 'badge-' + a.tone, big: a.impact === 2 && a.tone !== 'neutral' ? 'counts double' : '' })); }

  // ---- Simulation ----
  quote(t) { const p = (this.state.data.live && this.state.data.corrected.cp[t]) || this.state.data.original.cp[t], a = r2(p[p.length - 1]); return { price: a, change: r2((p[p.length - 1] / p[p.length - 2] - 1) * 100) }; }
  say(ok, text) { clearTimeout(this.timer); this.setState({ msg: { ok, text } }); this.timer = setTimeout(() => this.setState({ msg: null }), 5000); }
  save(port) { this.setState({ port }); try { localStorage.setItem('dax-portfolio', JSON.stringify(port)); } catch (e) {} }
  trade(action, t, n) {
    if (!(n > 0)) return this.say(false, 'Enter a valid number of shares.');
    const p = JSON.parse(JSON.stringify(this.state.port)), { price } = this.quote(t), h = p.holdings[t], value = r2(n * price), fee = r2(Math.max(value * 0.001, 5));
    const buy = action === 'buy', total = r2(buy ? value + fee : value - fee);
    if (buy && total > p.cash) return this.say(false, `Not enough cash. Need ${eur(total)} (incl. ${eur(fee)} fee), available ${eur(p.cash)}.`);
    if (!buy && (!h || h.shares < n - 0.00005)) return this.say(false, `Not enough shares. Holding ${de(h ? h.shares : 0)}, tried to sell ${de(n)}.`);
    p.cash = r2(p.cash + (buy ? -total : total));
    if (buy) { const m = (h ? h.shares : 0) + n; p.holdings[t] = { avgCost: r2(((h ? h.avgCost * h.shares : 0) + total) / m), shares: r4(m) }; }
    else { h.shares = r4(h.shares - n); if (h.shares < 0.00005) delete p.holdings[t]; }
    p.history.push({ timestamp: new Date().toLocaleString('de-DE'), action, ticker: t, shares: r4(n), price, fee, total, cashAfter: p.cash });
    this.save(p); this.setState({ shares: '' });
    this.say(true, `${buy ? 'Bought' : 'Sold'} ${de(n)} share(s) of ${t} at ${eur(price)}: trade ${eur(value)} ${buy ? '+' : '−'} fee ${eur(fee)} = ${eur(total)}.`);
  }

  renderVals() {
    const s = this.state, ready = !!s.data, go = (page) => () => { this.setState({ page, asking: false }); window.scrollTo(0, 0); };
    const group = (items, key, extra) => items.map(([v, label]) => ({ label, on: s[key] === v ? 'active' : '', pressed: s[key] === v ? 'true' : 'false', pick: () => this.setState({ [key]: v, ...(extra || {}) }) }));
    const nav = {}; for (const p of ['home', 'signals', 'study', 'sim']) nav[p] = { on: s.page === p ? 'active' : '', cur: s.page === p ? 'page' : undefined, go: go(p) };
    const v = {
      nav, loading: !ready, loadText: s.error ? 'The data could not be loaded. Reload the page to try again.' : 'Loading market data…',
      isHome: ready && s.page === 'home', isSignals: ready && s.page === 'signals', isStudy: ready && s.page === 'study', isSim: ready && s.page === 'sim',
      modes: group([['original', 'Original'], ['corrected', 'Corrected']], 'mode', { range: null }),
      homePeriods: group([['1m', '1M'], ['6m', '6M'], ['1y', '1Y'], ['all', 'All']], 'period'),
      sorts: group([['ticker', 'Ticker'], ['change', 'Day %'], ['week', 'Week %'], ['price', 'Price']], 'sort'),
      chartTypes: group([['line', 'Line'], ['candlestick', 'Candle']], 'type'),
      studyPeriods: group([['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['1y', '1Y'], ['all', 'All']], 'speriod'),
      filters: group([['all', 'All'], ['buy', 'Buy'], ['sell', 'Sell'], ['none', 'Unclear']], 'filter'),
      weights: group([['charts', 'Charts only'], ['equal', 'Equal'], ['news', 'News first']], 'weight'),
      corrPeriods: group([['all_time', 'All Time'], ['one_year', '1 Year'], ['one_month', '1 Month']], 'corrPeriod'),
      indButtons: ['SMA_10', 'SMA_20', 'EMA_12', 'EMA_26', 'BB', 'MACD', 'RSI'].map((k) => ({ label: LABEL[k], on: s.on[k] ? 'active' : '', pressed: s.on[k] ? 'true' : 'false', pick: () => this.setState({ on: { ...s.on, [k]: !s.on[k] } }) })),
      refCmp: this.refCmp, refCompare: this.refs_.compare, refPrice: this.refs_.price, refMacd: this.refs_.macd, refRsi: this.refs_.rsi, refSignal: this.refs_.signal, refCum: this.refs_.cum, refCorr: this.refs_.corr,
      q: s.q, setQ: (e) => this.setState({ q: e.target.value }), hasCompare: s.compared.length > 0, noCompare: !s.compared.length,
      compare: () => this.setState({ compared: [...this.cmp.selectedOptions].map((o) => o.value) }),
      clearCompare: () => { [...this.cmp.options].forEach((o) => { o.selected = false; }); this.setState({ compared: [] }); },
      ticker: s.ticker, setTicker: (e) => this.setState({ ticker: e.target.value, ran: null, range: null }), showMacd: !!s.on.MACD, showRsi: !!s.on.RSI,
      closeMacd: () => this.setState({ on: { ...s.on, MACD: false } }), closeRsi: () => this.setState({ on: { ...s.on, RSI: false } }),
      pnlInd: s.pnlInd, setPnlInd: (e) => this.setState({ pnlInd: e.target.value }), runPnl: () => this.setState({ ran: s.pnlInd, range: null }), hasPnl: !!s.ran, noPnl: !s.ran, pnlNone: '',
      tradeT: s.tradeT, setTradeT: (e) => this.setState({ tradeT: e.target.value }), shares: s.shares, setShares: (e) => this.setState({ shares: e.target.value }),
      buy: () => this.trade('buy', s.tradeT, parseFloat(s.shares)), sell: () => this.trade('sell', s.tradeT, parseFloat(s.shares)),
      resetLabel: s.asking ? 'Click again to reset' : 'Reset', reset: () => { if (!s.asking) { this.setState({ asking: true }); return; } this.save(START); this.setState({ asking: false }); this.say(true, 'Portfolio reset: starting fresh with €5,000.'); },
      hasMsg: !!s.msg, msg: s.msg ? s.msg.text : '', msgCls: s.msg && s.msg.ok ? 'alert-success' : 'alert-danger',
    };
    if (!ready) return v;
    const set = this.set(); v.asOf = set.cd[set.cd.length - 1];
    if (v.isHome) {
      const rows = this.cached('h' + s.mode, () => Object.keys(NAMES).filter((t) => set.cp[t]).map((t) => {
        const p = set.cp[t], n = p.length, day = (p[n - 1] / p[n - 2] - 1) * 100, week = (p[n - 1] / p[n - 6] - 1) * 100, z = p.slice(-60), lo = Math.min(...z), hi = Math.max(...z);
        return { ticker: t, name: NAMES[t], now: p[n - 1], price: de(p[n - 1]), dv: day, wv: week, day: plus(day) + day.toFixed(2) + '%', week: plus(week) + week.toFixed(2) + '%', dayCls: cls(day), weekCls: cls(week), stroke: day >= 0 ? '#22c55e' : '#ef4444',
          pts: z.map((y, i) => (i / 59 * 160).toFixed(1) + ',' + (38 - (y - lo) / (hi - lo || 1) * 36).toFixed(1)).join(' '), open: () => this.openStock(t) };
      }));
      const q = s.q.trim().toLowerCase(), by = { change: 'dv', week: 'wv', price: 'now' }[s.sort];
      v.cards = rows.filter((r) => (r.ticker + ' ' + r.name).toLowerCase().includes(q)).sort((a, b) => (by ? b[by] - a[by] : a.ticker.localeCompare(b.ticker)));
      v.noCards = !v.cards.length;
    }
    if (v.isStudy) {
      const d = this.series(s.mode, s.ticker), n = d.c.length, ch = (d.c[n - 1] / d.c[n - 2] - 1) * 100;
      Object.assign(v, { stockTitle: s.ticker + ' — ' + NAMES[s.ticker], stockPrice: de(d.c[n - 1]), stockChange: plus(ch) + ch.toFixed(2) + '%', stockBadge: ch >= 0 ? 'bg-success' : 'bg-danger', stockDate: 'on ' + d.dates[n - 1] });
      if (s.ran) {
        const sum = (a) => a.reduce((x, t) => x + t.profit, 0), shown = this.shownTrades(), total = sum(shown), wins = shown.filter((t) => t.profit > 0).length, sg = (x) => plus(x) + de(x);
        Object.assign(v, { pnlNet: sg(total), pnlNetCls: total >= 0 ? 'chg-positive' : 'chg-negative', pnlTrades: String(shown.length), pnlWin: shown.length ? (wins / shown.length * 100).toFixed(1) + '%' : 'N/A', pnlWinCls: shown.length && wins / shown.length >= 0.5 ? 'chg-positive' : 'chg-negative',
          cmpOld: sg(sum(this.trades('original', s.ticker, s.ran))), cmpNew: sg(sum(this.trades('saved', s.ticker, s.ran))), cmpHold: sg(holdPnl(this.series('saved', s.ticker))),
          pnlNote: s.mode === 'original' ? 'Original: uses the opening price as the close, trades at the same moment as the signal and ignores costs.' : 'Corrected: trades at the next day’s open and pays 0.1% per buy or sell. A position still open at the end is valued at the last close.' });
      }
      v.corrBasis = s.mode === 'original' ? 'by price level' : 'by daily returns';
      v.corr = this.corr().map((c, i) => ({ rank: String(i + 1), ticker: c.ticker, name: NAMES[c.ticker], value: c.r.toFixed(3), width: Math.max(0, Math.round(c.r * 100)) + '%', open: () => this.openStock(c.ticker) }));
      const mine = s.data.latest.items.filter((a) => a.tickers.includes(s.ticker)), useLive = s.mode !== 'original' && mine.length > 0;
      const list = s.mode === 'original' ? s.data.news.slice(0, 15).map((a) => ({ ...a, s: 0 })) : s.data.news.filter((a) => a.m.includes(s.ticker)).slice(0, 15);
      v.newsBadge = useLive ? 'Latest' : 'Saved in February 2026'; v.liveNews = useLive; v.oldNews = !useLive;
      v.stockNews = this.newsRows(mine);
      v.news = useLive ? mine.map((a) => ({ k: a.tone })) : list.map((a) => { const k = a.s > 0.05 ? 'positive' : a.s < -0.05 ? 'negative' : 'neutral'; return { t: a.t, d: a.d, score: (a.s > 0 ? '+' : '') + a.s, label: k[0].toUpperCase() + k.slice(1), k, badge: 'badge-' + k, width: Math.abs(a.s) * 100 + '%', color: { positive: '#22c55e', negative: '#ef4444', neutral: '#94a3b8' }[k] }; });
      v.oldList = useLive ? [] : v.news;
      const count = (k) => String(v.news.filter((a) => a.k === k).length);
      Object.assign(v, { nPos: count('positive'), nNeu: count('neutral'), nNeg: count('negative'), hasNews: v.news.length > 0, noNews: !v.news.length });
    }
    const stamp = (x) => new Date(x).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
    const closeDay = s.data.corrected.hd[s.data.corrected.hd.length - 1];
    Object.assign(v, { pricesTo: closeDay, newsTime: s.data.latest.updated ? stamp(s.data.latest.updated) : 'not loaded', stale: !s.data.fresh, freshOk: s.data.fresh, buyTitle: s.data.fresh ? 'Buy signals' : 'Buy signals back then', sellTitle: s.data.fresh ? 'Sell signals' : 'Sell signals back then' });
    if (v.isSignals || v.isHome) {
      const all = this.cached('board', () => Object.keys(NAMES).filter((t) => s.data.corrected.hp[t]).map((t) => { const x = this.series('corrected', t), b = board(x), i = x.c.length - 1; return { t, b, why: reasons(x, b), price: x.c[i], ch: (x.c[i] / x.c[i - 1] - 1) * 100 }; })).map((r) => {
        const items = s.data.latest.items.filter((a) => a.tickers.includes(r.t)), score = s.data.fresh ? newsScore(items, Date.now()) : null;
        return { ...r, items, score, mix: combine(r.b.votes, score, WEIGHTS[s.weight]) };
      });
      const order = { buy: 0, none: 1, sell: 2 }, name = { buy: 'Buy signal', sell: 'Sell signal', none: 'Unclear' };
      v.nBuy = String(all.filter((r) => r.mix.kind === 'buy').length); v.nSell = String(all.filter((r) => r.mix.kind === 'sell').length); v.nNone = String(all.filter((r) => r.mix.kind === 'none').length);
      if (v.isSignals) {
        const avg = (k) => all.reduce((a, r) => a + r.b[k], 0) / all.length, pc = (x) => plus(x) + (x * 100).toFixed(1) + '%';
        Object.assign(v, { recRule: pc(avg('rule')), recHold: pc(avg('hold')), recWins: `${all.filter((r) => r.b.rule > r.b.hold).length} of ${all.length}`, recFrom: s.data.corrected.hd[WARMUP + 1] });
        v.board = all.filter((r) => s.filter === 'all' || r.mix.kind === s.filter).sort((a, b) => order[a.mix.kind] - order[b.mix.kind] || (a.mix.kind === 'sell' ? a.mix.total - b.mix.total : b.mix.total - a.mix.total) || a.b.since - b.b.since).map((r) => {
          const news = r.items, bad = news.filter((a) => a.tone === 'negative').length, good = news.filter((a) => a.tone === 'positive').length, k = r.mix.kind, sc = (x) => (x < 0 ? '−' : '+') + Math.abs(x).toFixed(2), moved = k !== r.b.kind;
          const clash = s.data.fresh && ((k === 'buy' && bad > good) || (k === 'sell' && good > bad));
          return { ticker: r.t, name: NAMES[r.t], price: de(r.price), ch: plus(r.ch) + r.ch.toFixed(2) + '%', chCls: cls(r.ch), signal: s.data.fresh ? name[k] : { buy: 'Was buy', sell: 'Was sell', none: 'Was unclear' }[k], sigCls: 'sig' + (s.data.fresh ? ' sig-' + k : ''), since: !s.data.fresh ? 'on ' + closeDay : moved ? 'charts alone: ' + name[r.b.kind].toLowerCase() : r.b.since === 1 ? 'charts: new' : 'charts: since ' + r.b.sinceDate,
            total: sc(r.mix.total), parts: `Charts ${sc(r.mix.charts)}` + (r.score == null || s.weight === 'charts' ? '' : `, news ${sc(r.score)}`), moved, votes: r.b.votes + ' of 7 rules',
            why: r.why.map((w) => ({ text: w.text, mark: w.good ? '▲' : '▼', cls: w.good ? 'chg-positive' : 'chg-negative' })), rule: pc(r.b.rule), hold: pc(r.b.hold), ruleCls: r.b.rule > r.b.hold ? 'chg-positive' : 'chg-negative',
            news: !news.length ? 'No recent item' : [good && good + ' positive', bad && bad + ' negative', news.length - good - bad && (news.length - good - bad) + ' neutral'].filter(Boolean).join(', '), clash, open: () => this.openStock(r.t) };
        });
        v.noBoard = !v.board.length; v.hasBoard = !v.noBoard;
        v.latest = this.newsRows([...s.data.latest.items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))); v.noLatest = !v.latest.length;
      }
    }
    if (v.isSim) {
      const p = s.port, held = Object.entries(p.holdings), hv = held.reduce((a, [t, h]) => a + h.shares * this.quote(t).price, 0), total = p.cash + hv, pnl = total - p.initialCash, q = this.quote(s.tradeT), n = parseFloat(s.shares), value = n * q.price, fee = r2(Math.max(value * 0.001, 5));
      Object.assign(v, { sCash: eur(p.cash), sHold: eur(hv), sTotal: eur(total), sPnl: `${plus(pnl)}${eur(pnl)} (${plus(pnl)}${de(pnl / p.initialCash * 100)}%)`, sPnlCls: cls(pnl), tPrice: eur(q.price), tCls: cls(q.change), tChg: plus(q.change) + de(q.change) + '%', tCost: n > 0 ? `Trade: ${eur(value)} + fee: ${eur(fee)} = ${eur(value + fee)}` : 'Fee: 0.1%, at least € 5,00',
        nHold: String(held.length), hasHold: held.length > 0, noHold: !held.length, nHist: String(p.history.length), hasHist: p.history.length > 0, noHist: !p.history.length,
        holds: held.map(([t, h]) => { const c = this.quote(t).price, g = (c - h.avgCost) * h.shares; return { ticker: t, name: NAMES[t], shares: de(h.shares), avg: eur(h.avgCost), cur: eur(c), value: eur(c * h.shares), pnl: plus(g) + eur(g), pct: plus(g) + de((c / h.avgCost - 1) * 100) + '%', cls: cls(g), sellAll: () => this.trade('sell', t, h.shares) }; }),
        hist: [...p.history].reverse().map((h) => ({ time: h.timestamp, badge: h.action === 'buy' ? 'bg-success' : 'bg-danger', action: h.action.toUpperCase(), ticker: h.ticker, name: NAMES[h.ticker], shares: de(h.shares), price: eur(h.price), fee: eur(h.fee || 0), total: eur(h.total), after: eur(h.cashAfter) })) });
    }
    return v;
  }
}

const study = new Study();
study.start();
Vue.createApp({ template: '#page', setup: () => ({ v: study.shown }) }).mount('#app');
study.load();
