'use strict';

// ── Plotly base layout ───────────────────────────────────────
const BASE_LAYOUT = {
  paper_bgcolor: 'transparent',
  plot_bgcolor: 'transparent',
  font: { color: '#e2e8f4', size: 11 },
  hovermode: 'x unified',
  hoverlabel: { bgcolor: '#1d2535', font: { color: '#e2e8f4', size: 11 } },
  legend: { bgcolor: 'transparent', font: { color: '#e2e8f4', size: 10 } },
  xaxis: {
    gridcolor: 'rgba(255,255,255,0.06)',
    linecolor: 'rgba(255,255,255,0.1)',
    tickfont: { color: '#8b9ab3' },
    rangeslider: { visible: false },
  },
  yaxis: {
    gridcolor: 'rgba(255,255,255,0.06)',
    linecolor: 'rgba(255,255,255,0.1)',
    tickfont: { color: '#8b9ab3' },
  },
};

const IND_COLORS = {
  SMA_10: '#ffd166',
  SMA_20: '#fb923c',
  EMA_12: '#c084fc',
  EMA_26: '#f472b6',
  BB: '#60a5fa',
  MACD: '#34d399',
  RSI: '#f87171',
};

// Permanent shapes for each chart (crosshair sync appends to these)
const _baseShapes = { 'price-chart': [], 'macd-chart': [], 'rsi-chart': [] };

const CROSSHAIR_SHAPE = xVal => ({
  type: 'line', xref: 'x', yref: 'paper',
  x0: xVal, x1: xVal, y0: 0, y1: 1,
  line: { color: 'rgba(255,255,255,0.28)', width: 1, dash: 'dot' },
});

function syncCrosshair(sourceId, xVal) {
  ['price-chart', 'macd-chart', 'rsi-chart'].forEach(id => {
    if (id === sourceId) return;
    const el = document.getElementById(id);
    if (!el || !el._fullLayout) return;
    Plotly.relayout(id, { shapes: [...(_baseShapes[id] || []), CROSSHAIR_SHAPE(xVal)] });
  });
}

function clearCrosshair(sourceId) {
  ['price-chart', 'macd-chart', 'rsi-chart'].forEach(id => {
    if (id === sourceId) return;
    const el = document.getElementById(id);
    if (!el || !el._fullLayout) return;
    Plotly.relayout(id, { shapes: _baseShapes[id] || [] });
  });
}

function attachHoverSync(chartId) {
  const el = document.getElementById(chartId);
  if (el.dataset.hoverSynced) return;
  el.dataset.hoverSynced = '1';
  el.on('plotly_hover', evt => {
    const pt = evt.points && evt.points[0];
    if (pt) syncCrosshair(chartId, pt.x);
  });
  el.on('plotly_unhover', () => clearCrosshair(chartId));
}

function purgeChart(id) {
  const el = document.getElementById(id);
  if (el) delete el.dataset.hoverSynced;
  Plotly.purge(id);
}

// ── State ────────────────────────────────────────────────────
let currentTicker = INITIAL_TICKER;
let stockData = null;
let pnlData = null;
let activePeriod = '1y';
let activeChartType = 'line';
let activeIndicators = new Set();
let corrPeriod = 'all_time';
let corrData = null;

// ── Period filter ────────────────────────────────────────────
function sliceByPeriod(dates, period) {
  if (period === 'all') return { start: 0 };
  const last = new Date(dates[dates.length - 1]);
  const days = { '1m': 30, '3m': 90, '6m': 180, '1y': 365, '2y': 730 }[period] || 365;
  const cutoff = new Date(last.getTime() - days * 86400000);
  const idx = dates.findIndex(d => new Date(d) >= cutoff);
  return { start: Math.max(0, idx) };
}

function slicedArrays(obj, keys, start) {
  const result = { dates: obj.dates.slice(start) };
  keys.forEach(k => { if (obj[k]) result[k] = obj[k].slice(start); });
  return result;
}

// ── Build price chart traces ─────────────────────────────────
function buildPriceTraces(sd, start) {
  const dates = sd.dates.slice(start);
  const close = sd.close.slice(start);
  const open  = sd.open.slice(start);
  const high  = sd.high.slice(start);
  const low   = sd.low.slice(start);
  const traces = [];

  if (activeChartType === 'candlestick') {
    traces.push({
      type: 'candlestick',
      x: dates, open, high, low, close,
      name: currentTicker,
      increasing: { line: { color: '#22c55e' }, fillcolor: 'rgba(34,197,94,.3)' },
      decreasing: { line: { color: '#ef4444' }, fillcolor: 'rgba(239,68,68,.3)' },
      showlegend: false,
    });
  } else {
    traces.push({
      type: 'scatter', mode: 'lines',
      x: dates, y: close,
      name: currentTicker,
      line: { color: '#00d4aa', width: 2 },
      showlegend: true,
    });
  }

  // Overlay indicators on the main chart
  if (activeIndicators.has('SMA_10')) {
    traces.push({ type: 'scatter', mode: 'lines', x: dates, y: sd.sma_10.slice(start),
      name: 'SMA 10', line: { color: IND_COLORS.SMA_10, width: 1.5, dash: 'dot' } });
  }
  if (activeIndicators.has('SMA_20')) {
    traces.push({ type: 'scatter', mode: 'lines', x: dates, y: sd.sma_20.slice(start),
      name: 'SMA 20', line: { color: IND_COLORS.SMA_20, width: 1.5, dash: 'dot' } });
  }
  if (activeIndicators.has('EMA_12')) {
    traces.push({ type: 'scatter', mode: 'lines', x: dates, y: sd.ema_12.slice(start),
      name: 'EMA 12', line: { color: IND_COLORS.EMA_12, width: 1.5, dash: 'dash' } });
  }
  if (activeIndicators.has('EMA_26')) {
    traces.push({ type: 'scatter', mode: 'lines', x: dates, y: sd.ema_26.slice(start),
      name: 'EMA 26', line: { color: IND_COLORS.EMA_26, width: 1.5, dash: 'dash' } });
  }
  if (activeIndicators.has('BB')) {
    const bbH = sd.bb_high.slice(start);
    const bbL = sd.bb_low.slice(start);
    const bbM = sd.bb_mid.slice(start);
    traces.push({
      type: 'scatter', mode: 'lines', x: dates, y: bbH,
      name: 'BB Upper', line: { color: IND_COLORS.BB, width: 1, dash: 'dot' },
      showlegend: false,
    });
    traces.push({
      type: 'scatter', mode: 'lines', x: dates, y: bbL,
      name: 'BB Lower', line: { color: IND_COLORS.BB, width: 1, dash: 'dot' },
      fill: 'tonexty', fillcolor: 'rgba(96,165,250,0.06)',
      showlegend: false,
    });
    traces.push({
      type: 'scatter', mode: 'lines', x: dates, y: bbM,
      name: 'BB Mid', line: { color: IND_COLORS.BB, width: 1 },
    });
  }

  return traces;
}

// ── Render price chart ───────────────────────────────────────
function renderPriceChart() {
  if (!stockData) return;
  const { start } = sliceByPeriod(stockData.dates, activePeriod);
  const traces = buildPriceTraces(stockData, start);

  Plotly.react('price-chart', traces, {
    ...BASE_LAYOUT,
    margin: { t: 10, b: 40, l: 65, r: 20 },
    showlegend: activeIndicators.size > 0,
  }, { responsive: true, displayModeBar: false });
  attachHoverSync('price-chart');
}

// ── MACD sub-chart ───────────────────────────────────────────
function renderMacd() {
  if (!stockData) return;
  const { start } = sliceByPeriod(stockData.dates, activePeriod);
  const dates = stockData.dates.slice(start);
  const macd  = stockData.macd.slice(start);
  const sig   = stockData.macd_signal.slice(start);
  const hist  = stockData.macd_hist.slice(start);

  const barColors = hist.map(v => v >= 0 ? 'rgba(34,197,94,0.7)' : 'rgba(239,68,68,0.7)');

  Plotly.react('macd-chart', [
    { type: 'bar', x: dates, y: hist, name: 'Histogram', marker: { color: barColors }, showlegend: false },
    { type: 'scatter', mode: 'lines', x: dates, y: macd, name: 'MACD', line: { color: '#34d399', width: 1.5 } },
    { type: 'scatter', mode: 'lines', x: dates, y: sig, name: 'Signal', line: { color: '#f87171', width: 1.5 } },
  ], {
    ...BASE_LAYOUT,
    margin: { t: 5, b: 35, l: 65, r: 10 },
    showlegend: true,
    barmode: 'overlay',
  }, { responsive: true, displayModeBar: false });
  attachHoverSync('macd-chart');
}

// ── RSI sub-chart ────────────────────────────────────────────
function renderRsi() {
  if (!stockData) return;
  const { start } = sliceByPeriod(stockData.dates, activePeriod);
  const dates = stockData.dates.slice(start);
  const rsi   = stockData.rsi.slice(start);

  const rsiBaseShapes = [
    { type: 'rect', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 70, y1: 100,
      fillcolor: 'rgba(239,68,68,0.06)', line: { width: 0 } },
    { type: 'rect', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 30,
      fillcolor: 'rgba(34,197,94,0.06)', line: { width: 0 } },
  ];
  _baseShapes['rsi-chart'] = rsiBaseShapes;

  Plotly.react('rsi-chart', [
    { type: 'scatter', mode: 'lines', x: dates, y: rsi,
      name: 'RSI', line: { color: '#f87171', width: 1.5 }, fill: 'tozeroy', fillcolor: 'rgba(248,113,113,0.08)' },
    { type: 'scatter', mode: 'lines', x: dates, y: Array(dates.length).fill(70),
      name: 'Overbought', line: { color: '#ef4444', width: 1, dash: 'dot' }, showlegend: false },
    { type: 'scatter', mode: 'lines', x: dates, y: Array(dates.length).fill(30),
      name: 'Oversold', line: { color: '#22c55e', width: 1, dash: 'dot' }, showlegend: false },
  ], {
    ...BASE_LAYOUT,
    margin: { t: 5, b: 35, l: 55, r: 10 },
    yaxis: { ...BASE_LAYOUT.yaxis, range: [0, 100] },
    showlegend: false,
    shapes: rsiBaseShapes,
  }, { responsive: true, displayModeBar: false });
  attachHoverSync('rsi-chart');
}

// ── Header summary ───────────────────────────────────────────
function updateHeader() {
  if (!stockData) return;
  const close = stockData.close.filter(v => v != null);
  const cur = close[close.length - 1];
  const prev = close[close.length - 2] || cur;
  const chgPct = ((cur - prev) / prev * 100).toFixed(2);
  const positive = chgPct >= 0;

  document.getElementById('stock-title').textContent =
    `${currentTicker} — ${ALL_COMPANIES[currentTicker] || ''}`;
  document.getElementById('stock-price').textContent =
    cur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const badge = document.getElementById('stock-change');
  badge.textContent = `${positive ? '+' : ''}${chgPct}%`;
  badge.className = `badge ms-2 ${positive ? 'bg-success' : 'bg-danger'}`;
}

// ── Load stock data ──────────────────────────────────────────
async function loadStock(ticker) {
  currentTicker = ticker;
  stockData = null;

  const resp = await fetch(`/api/stock/${ticker}`);
  if (!resp.ok) return;
  stockData = await resp.json();

  updateHeader();
  renderPriceChart();

  if (activeIndicators.has('MACD')) renderMacd();
  if (activeIndicators.has('RSI')) renderRsi();

  // Reset PnL section
  document.getElementById('pnl-results').style.display = 'none';
  document.getElementById('pnl-placeholder').style.display = '';

  loadCorrelations(ticker);
  loadNews(ticker);
}

// ── PnL analysis ─────────────────────────────────────────────
function renderPnlSummary(net, trades, wins) {
  const nEl = document.getElementById('pnl-net');
  nEl.textContent = (net >= 0 ? '+' : '') + net.toLocaleString('de-DE', { minimumFractionDigits: 2 });
  nEl.className = 'fs-3 fw-bold ' + (net >= 0 ? 'chg-positive' : 'chg-negative');

  document.getElementById('pnl-trades').textContent = trades;

  const wr = trades ? ((wins / trades) * 100).toFixed(1) + '%' : 'N/A';
  const wrEl = document.getElementById('pnl-winrate');
  wrEl.textContent = wr;
  wrEl.className = 'fs-3 fw-bold ' + (trades && wins / trades >= 0.5 ? 'chg-positive' : 'chg-negative');
}

function renderCumPnlChart(cumEntries) {
  if (!cumEntries.length) return;
  const cumDates = cumEntries.map(p => p.date);
  const cumVals  = cumEntries.map(p => p.cumulative);
  const colors   = cumVals.map(v => v >= 0 ? '#22c55e' : '#ef4444');

  Plotly.react('cum-pnl-chart', [
    {
      type: 'scatter', mode: 'lines+markers',
      x: cumDates, y: cumVals,
      name: 'Cumulative PnL',
      line: { color: '#00d4aa', width: 2 },
      marker: { color: colors, size: 5 },
      fill: 'tozeroy', fillcolor: 'rgba(0,212,170,0.08)',
      hovertemplate: '%{x}<br>PnL: <b>%{y:+.2f}</b><extra></extra>',
    },
  ], {
    ...BASE_LAYOUT,
    margin: { t: 30, b: 35, l: 65, r: 20 },
    title: { text: 'Cumulative PnL (points)', font: { color: '#8b9ab3', size: 12 }, x: 0.01 },
    yaxis: { ...BASE_LAYOUT.yaxis, zeroline: true, zerolinecolor: 'rgba(255,255,255,0.2)' },
    showlegend: false,
    shapes: [{ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 0,
      line: { color: 'rgba(255,255,255,0.25)', width: 1, dash: 'dot' } }],
  }, { responsive: true, displayModeBar: false });
}

function attachPnlRangeListener() {
  const el = document.getElementById('signal-chart');
  if (el.dataset.pnlRangeSynced) return;
  el.dataset.pnlRangeSynced = '1';

  el.on('plotly_relayout', evt => {
    if (!pnlData) return;

    // Double-click reset — restore full-range metrics
    if (evt['xaxis.autorange'] === true) {
      const wins = pnlData.cumulative_pnl.filter(p => p.profit > 0).length;
      renderPnlSummary(pnlData.net_profit, pnlData.buy_dates.length, wins);
      renderCumPnlChart(pnlData.cumulative_pnl);
      return;
    }

    const r0 = evt['xaxis.range[0]'];
    const r1 = evt['xaxis.range[1]'];
    if (!r0 || !r1) return;

    const d0 = r0.slice(0, 10);
    const d1 = r1.slice(0, 10);

    // Keep only completed trades fully within the selected range
    let running = 0;
    const filtered = [];
    for (let i = 0; i < pnlData.buy_dates.length; i++) {
      if (pnlData.buy_dates[i] >= d0 && pnlData.sell_dates[i] <= d1) {
        const profit = Math.round((pnlData.sell_prices[i] - pnlData.buy_prices[i]) * 100) / 100;
        running = Math.round((running + profit) * 100) / 100;
        filtered.push({ date: pnlData.sell_dates[i], cumulative: running, profit });
      }
    }

    const wins = filtered.filter(t => t.profit > 0).length;
    renderPnlSummary(running, filtered.length, wins);
    renderCumPnlChart(filtered);
  });
}

async function runPnl() {
  const indicator = document.getElementById('pnl-indicator-select').value;
  document.getElementById('pnl-loading').style.display = '';
  document.getElementById('pnl-placeholder').style.display = 'none';
  document.getElementById('pnl-results').style.display = 'none';

  const resp = await fetch(`/api/signals/${currentTicker}/${indicator}`);
  const data = await resp.json();
  document.getElementById('pnl-loading').style.display = 'none';

  if (data.error) {
    alert('Error computing signals: ' + data.error);
    return;
  }

  pnlData = data;

  const wins = data.cumulative_pnl.filter(p => p.profit > 0).length;
  renderPnlSummary(data.net_profit, data.buy_dates.length, wins);

  // Signal overlay chart (full history, rangeslider enabled)
  const close = stockData.close;
  const dates = stockData.dates;

  Plotly.react('signal-chart', [
    {
      type: 'scatter', mode: 'lines', x: dates, y: close,
      name: currentTicker, line: { color: '#00d4aa', width: 1.5 }, showlegend: false,
    },
    {
      type: 'scatter', mode: 'markers',
      x: data.buy_dates, y: data.buy_prices,
      name: 'Buy', marker: { symbol: 'triangle-up', size: 10, color: '#22c55e' },
    },
    {
      type: 'scatter', mode: 'markers',
      x: data.sell_dates, y: data.sell_prices,
      name: 'Sell', marker: { symbol: 'triangle-down', size: 10, color: '#ef4444' },
    },
  ], {
    ...BASE_LAYOUT,
    margin: { t: 10, b: 60, l: 65, r: 20 },
    title: { text: `${indicator} — drag the slider below to filter by date range`, font: { color: '#8b9ab3', size: 12 }, x: 0.01 },
    showlegend: true,
    xaxis: {
      ...BASE_LAYOUT.xaxis,
      rangeslider: { visible: true, thickness: 0.07, bgcolor: 'rgba(255,255,255,0.03)' },
    },
  }, { responsive: true, displayModeBar: false });

  attachPnlRangeListener();
  renderCumPnlChart(data.cumulative_pnl);
  document.getElementById('pnl-results').style.display = '';
}

// ── Correlations ─────────────────────────────────────────────
async function loadCorrelations(ticker) {
  document.getElementById('corr-loading').style.display = '';
  const resp = await fetch(`/api/correlations/${ticker}`);
  corrData = await resp.json();
  document.getElementById('corr-loading').style.display = 'none';
  renderCorrelations();
}

function renderCorrelations() {
  if (!corrData) return;
  const list = corrData[corrPeriod] || [];
  const el = document.getElementById('corr-list');
  el.innerHTML = '';
  list.forEach((item, i) => {
    const pct = Math.round(item.correlation * 100);
    const row = document.createElement('div');
    row.className = 'corr-item';
    row.innerHTML = `
      <span style="min-width:22px;font-weight:700;color:#8b9ab3">${i + 1}</span>
      <div style="flex:1;min-width:0">
        <div class="fw-semibold" style="font-size:.85rem">${item.ticker}</div>
        <div class="text-muted" style="font-size:.7rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${item.name}</div>
      </div>
      <div style="min-width:80px">
        <div class="corr-bar-wrap"><div class="corr-bar" style="width:${pct}%"></div></div>
        <div class="text-end" style="font-size:.75rem;font-weight:700;color:#00d4aa;margin-top:2px">${item.correlation.toFixed(3)}</div>
      </div>
    `;
    row.addEventListener('click', () => window.location.href = `/study?ticker=${item.ticker}`);
    el.appendChild(row);
  });

  // Mini comparison chart
  if (!list.length) return;
  const tickers = [currentTicker, ...list.map(l => l.ticker)];
  fetch(`/api/compare?tickers=${tickers.join(',')}`)
    .then(r => r.json())
    .then(data => {
      const traces = tickers.map((t, i) => {
        const d = data[t];
        if (!d) return null;
        const base = d.prices[0];
        return {
          type: 'scatter', mode: 'lines',
          x: d.dates, y: d.prices.map(p => +((p - base) / base * 100).toFixed(3)),
          name: t,
          line: { color: i === 0 ? '#00d4aa' : `hsl(${200 + i * 40},70%,65%)`, width: i === 0 ? 2 : 1.5 },
        };
      }).filter(Boolean);
      Plotly.react('corr-chart', traces, {
        ...BASE_LAYOUT,
        margin: { t: 10, b: 35, l: 55, r: 10 },
        yaxis: { ...BASE_LAYOUT.yaxis, ticksuffix: '%' },
        showlegend: true,
      }, { responsive: true, displayModeBar: false });
    });
}

// ── News ─────────────────────────────────────────────────────
async function loadNews(ticker) {
  document.getElementById('news-loading').style.display = '';
  document.getElementById('news-placeholder').style.display = 'none';
  document.getElementById('news-list').innerHTML = '';
  document.getElementById('news-sentiment-summary').style.display = 'none';

  const resp = await fetch(`/api/news/${ticker}`);
  const data = await resp.json();
  document.getElementById('news-loading').style.display = 'none';

  const articles = data.articles || [];
  if (!articles.length) {
    document.getElementById('news-placeholder').style.display = '';
    document.getElementById('news-placeholder').innerHTML =
      '<i class="bi bi-newspaper display-4 d-block mb-2"></i>No news articles found';
    return;
  }

  const badge = document.getElementById('news-source-badge');
  badge.textContent = data.source === 'cached' ? 'Cached' : 'Live';

  const pos = articles.filter(a => a.sentiment === 'Positive').length;
  const neg = articles.filter(a => a.sentiment === 'Negative').length;
  const neu = articles.filter(a => a.sentiment === 'Neutral').length;
  document.getElementById('news-pos-count').textContent = pos;
  document.getElementById('news-neu-count').textContent = neu;
  document.getElementById('news-neg-count').textContent = neg;
  document.getElementById('news-sentiment-summary').style.display = '';

  const list = document.getElementById('news-list');
  articles.forEach(art => {
    const sentClass = art.sentiment === 'Positive' ? 'positive' : art.sentiment === 'Negative' ? 'negative' : 'neutral';
    const scoreBar = Math.abs(art.score) * 100;
    const card = document.createElement('div');
    card.className = 'news-card';
    card.innerHTML = `
      <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
        <div class="fw-semibold" style="font-size:.9rem;line-height:1.3">${art.title}</div>
        <span class="badge badge-${sentClass} text-nowrap">${art.sentiment}</span>
      </div>
      <div class="text-muted small mb-2">${art.date}</div>
      <p class="text-muted mb-2" style="font-size:.82rem;line-height:1.5">${art.preview || ''}</p>
      <div class="d-flex align-items-center gap-2">
        <span class="news-score">Sentiment score: ${art.score > 0 ? '+' : ''}${art.score}</span>
        <div style="flex:1;height:4px;background:rgba(255,255,255,.08);border-radius:2px;overflow:hidden">
          <div style="width:${scoreBar}%;height:100%;background:${sentClass === 'positive' ? '#22c55e' : sentClass === 'negative' ? '#ef4444' : '#94a3b8'};border-radius:2px"></div>
        </div>
        ${art.url ? `<a href="${art.url}" target="_blank" class="text-accent small text-decoration-none">Read <i class="bi bi-box-arrow-up-right"></i></a>` : ''}
      </div>
    `;
    list.appendChild(card);
  });
}

// ── Event wiring ─────────────────────────────────────────────
function wireEvents() {
  // Ticker select
  document.getElementById('ticker-select').addEventListener('change', e => {
    loadStock(e.target.value);
    history.replaceState(null, '', `/study?ticker=${e.target.value}`);
  });

  // Chart type
  document.getElementById('chart-type-btns').addEventListener('click', e => {
    const btn = e.target.closest('[data-type]');
    if (!btn) return;
    activeChartType = btn.dataset.type;
    document.querySelectorAll('#chart-type-btns [data-type]').forEach(b => b.classList.toggle('active', b === btn));
    renderPriceChart();
  });

  // Period buttons
  document.getElementById('study-period-btns').addEventListener('click', e => {
    const btn = e.target.closest('[data-period]');
    if (!btn) return;
    activePeriod = btn.dataset.period;
    document.querySelectorAll('#study-period-btns [data-period]').forEach(b => b.classList.toggle('active', b === btn));
    renderPriceChart();
    if (activeIndicators.has('MACD')) renderMacd();
    if (activeIndicators.has('RSI')) renderRsi();
  });

  // Indicator toggles (overlay indicators + MACD/RSI sub-chart buttons)
  document.querySelectorAll('.ind-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const ind = btn.dataset.ind;
      if (activeIndicators.has(ind)) {
        activeIndicators.delete(ind);
        btn.classList.remove('active');
        if (ind === 'MACD') {
          document.getElementById('macd-section').style.cssText = 'display:none!important';
          purgeChart('macd-chart');
        }
        if (ind === 'RSI') {
          document.getElementById('rsi-section').style.cssText = 'display:none!important';
          purgeChart('rsi-chart');
        }
      } else {
        activeIndicators.add(ind);
        btn.classList.add('active');
        if (ind === 'MACD') {
          document.getElementById('macd-section').style.cssText = '';
          renderMacd();
        } else if (ind === 'RSI') {
          document.getElementById('rsi-section').style.cssText = '';
          renderRsi();
        }
      }
      renderPriceChart();
    });
  });

  // Close buttons for sub-charts
  document.getElementById('close-macd').addEventListener('click', () => {
    activeIndicators.delete('MACD');
    document.querySelector('.ind-btn[data-ind="MACD"]')?.classList.remove('active');
    document.getElementById('macd-section').style.cssText = 'display:none!important';
    purgeChart('macd-chart');
  });

  document.getElementById('close-rsi').addEventListener('click', () => {
    activeIndicators.delete('RSI');
    document.querySelector('.ind-btn[data-ind="RSI"]')?.classList.remove('active');
    document.getElementById('rsi-section').style.cssText = 'display:none!important';
    purgeChart('rsi-chart');
  });

  // PnL run
  document.getElementById('btn-run-pnl').addEventListener('click', runPnl);

  // Correlation period
  document.getElementById('corr-period-btns').addEventListener('click', e => {
    const btn = e.target.closest('[data-period]');
    if (!btn) return;
    corrPeriod = btn.dataset.period;
    document.querySelectorAll('#corr-period-btns [data-period]').forEach(b => b.classList.toggle('active', b === btn));
    renderCorrelations();
  });

  // News refresh
  document.getElementById('btn-refresh-news').addEventListener('click', () => loadNews(currentTicker));
}

// ── Boot ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  wireEvents();
  loadStock(INITIAL_TICKER);
});
