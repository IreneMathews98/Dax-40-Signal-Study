'use strict';

const PLOTLY_LAYOUT = {
  paper_bgcolor: 'transparent',
  plot_bgcolor: 'transparent',
  font: { color: '#e2e8f4', size: 11 },
  margin: { t: 20, b: 40, l: 55, r: 20 },
  xaxis: {
    gridcolor: 'rgba(255,255,255,0.06)',
    linecolor: 'rgba(255,255,255,0.1)',
    tickfont: { color: '#8b9ab3' },
  },
  yaxis: {
    gridcolor: 'rgba(255,255,255,0.06)',
    linecolor: 'rgba(255,255,255,0.1)',
    tickfont: { color: '#8b9ab3' },
  },
  legend: { bgcolor: 'transparent', font: { color: '#e2e8f4', size: 10 } },
  hovermode: 'x unified',
  hoverlabel: { bgcolor: '#1d2535', font: { color: '#e2e8f4', size: 11 } },
};

const COLORS = [
  '#00d4aa','#00a8ff','#ff6b6b','#ffd166','#c084fc',
  '#fb923c','#34d399','#60a5fa','#f472b6','#a3e635',
];

// ── State ───────────────────────────────────────────────────
let overviewData = {};
let activePeriod = '6m';
let activeSort = 'ticker';
let searchQuery = '';

// ── Helpers ─────────────────────────────────────────────────
function filterByPeriod(dates, prices, period) {
  if (period === 'all') return { dates, prices };
  const last = new Date(dates[dates.length - 1]);
  const cutoffs = { '1m': 30, '3m': 90, '6m': 180, '1y': 365 };
  const days = cutoffs[period] || 180;
  const cutoff = new Date(last.getTime() - days * 86400000);
  const idx = dates.findIndex(d => new Date(d) >= cutoff);
  return { dates: dates.slice(idx), prices: prices.slice(idx) };
}

function normalizePrices(prices) {
  if (!prices.length) return prices;
  const base = prices[0];
  return prices.map(p => +(((p - base) / base) * 100).toFixed(3));
}

function chgClass(v) {
  return v > 0 ? 'chg-positive' : v < 0 ? 'chg-negative' : 'chg-neutral';
}

function chgSign(v) { return v > 0 ? '+' : ''; }

// ── Sparkline (mini SVG path) ────────────────────────────────
function drawSparkline(container, prices, positive) {
  const w = container.offsetWidth || 160, h = 40;
  const min = Math.min(...prices), max = Math.max(...prices);
  const range = max - min || 1;
  const pts = prices.map((p, i) => {
    const x = (i / (prices.length - 1)) * w;
    const y = h - ((p - min) / range) * (h - 4) - 2;
    return `${x},${y}`;
  }).join(' ');
  const color = positive ? '#22c55e' : '#ef4444';
  container.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>`;
}

// ── Render stock cards ───────────────────────────────────────
function renderCards() {
  const grid = document.getElementById('stock-grid');
  let entries = Object.entries(overviewData);

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    entries = entries.filter(([t, d]) =>
      t.toLowerCase().includes(q) || d.name.toLowerCase().includes(q)
    );
  }

  if (activeSort === 'change') entries.sort((a,b) => b[1].change_pct - a[1].change_pct);
  else if (activeSort === 'week') entries.sort((a,b) => b[1].week_pct - a[1].week_pct);
  else if (activeSort === 'price') entries.sort((a,b) => b[1].current - a[1].current);
  else entries.sort((a,b) => a[0].localeCompare(b[0]));

  grid.innerHTML = '';
  entries.forEach(([ticker, d]) => {
    const col = document.createElement('div');
    col.className = 'col-6 col-sm-4 col-md-3 col-xl-2';

    const positive = d.change_pct >= 0;
    const cls = chgClass(d.change_pct);
    const wkCls = chgClass(d.week_pct);
    const shortName = d.name.length > 22 ? d.name.slice(0, 21) + '…' : d.name;

    col.innerHTML = `
      <a class="stock-card d-block" href="/study?ticker=${ticker}">
        <div class="d-flex justify-content-between align-items-start mb-1">
          <div>
            <div class="ticker">${ticker}</div>
            <div class="company" title="${d.name}">${shortName}</div>
          </div>
          <div class="text-end">
            <div class="price">${d.current.toLocaleString('de-DE', {minimumFractionDigits:2,maximumFractionDigits:2})}</div>
            <div class="small ${cls} fw-semibold">${chgSign(d.change_pct)}${d.change_pct.toFixed(2)}%</div>
          </div>
        </div>
        <div class="sparkline" id="spark-${ticker}"></div>
        <div class="d-flex justify-content-between">
          <span class="small text-muted">Day</span>
          <span class="small ${cls} fw-semibold">${chgSign(d.change_pct)}${d.change_pct.toFixed(2)}%</span>
        </div>
        <div class="d-flex justify-content-between">
          <span class="small text-muted">Week</span>
          <span class="small ${wkCls} fw-semibold">${chgSign(d.week_pct)}${d.week_pct.toFixed(2)}%</span>
        </div>
      </a>`;
    grid.appendChild(col);

    requestAnimationFrame(() => {
      const sparkEl = document.getElementById(`spark-${ticker}`);
      if (sparkEl && d.prices.length) drawSparkline(sparkEl, d.prices, positive);
    });
  });

  grid.style.display = '';
}

// ── Comparison chart ─────────────────────────────────────────
function renderCompareChart(tickers) {
  const chartDiv = document.getElementById('compare-chart');
  const placeholder = document.getElementById('compare-placeholder');

  if (!tickers.length) {
    placeholder.style.display = '';
    chartDiv.style.display = 'none';
    return;
  }

  placeholder.style.display = 'none';
  chartDiv.style.display = 'block';

  const traces = tickers.map((ticker, i) => {
    const d = overviewData[ticker];
    if (!d) return null;
    const { dates, prices } = filterByPeriod(d.dates, d.prices, activePeriod);
    // Use full price series for comparison — need all-time for period filtering
    const norm = normalizePrices(prices);
    return {
      x: dates,
      y: norm,
      name: `${ticker}`,
      type: 'scatter',
      mode: 'lines',
      line: { color: COLORS[i % COLORS.length], width: 2 },
      hovertemplate: `<b>${ticker}</b><br>%{x}<br>%{y:.2f}%<extra></extra>`,
    };
  }).filter(Boolean);

  Plotly.react(chartDiv, traces, {
    ...PLOTLY_LAYOUT,
    margin: { t: 10, b: 40, l: 60, r: 20 },
    yaxis: { ...PLOTLY_LAYOUT.yaxis, ticksuffix: '%', title: { text: 'Normalised return %', font: { color: '#8b9ab3', size: 11 } } },
    showlegend: true,
  }, { responsive: true, displayModeBar: false });
}

// ── Full compare (needs full price history) ──────────────────
async function compareSelected() {
  const select = document.getElementById('compare-select');
  const tickers = [...select.selectedOptions].map(o => o.value);
  if (!tickers.length) return;

  const missing = tickers.filter(t => !overviewData[t]?.allDates);
  if (missing.length) {
    const resp = await fetch(`/api/compare?tickers=${missing.join(',')}`);
    const data = await resp.json();
    Object.entries(data).forEach(([t, d]) => {
      if (overviewData[t]) {
        overviewData[t].allDates = d.dates;
        overviewData[t].allPrices = d.prices;
      }
    });
  }

  const chartDiv = document.getElementById('compare-chart');
  const placeholder = document.getElementById('compare-placeholder');
  placeholder.style.display = 'none';
  chartDiv.style.display = 'block';

  const traces = tickers.map((ticker, i) => {
    const d = overviewData[ticker];
    if (!d) return null;
    const dates = d.allDates || d.dates;
    const prices = d.allPrices || d.prices;
    const { dates: fd, prices: fp } = filterByPeriod(dates, prices, activePeriod);
    const norm = normalizePrices(fp);
    return {
      x: fd,
      y: norm,
      name: ticker,
      type: 'scatter',
      mode: 'lines',
      line: { color: COLORS[i % COLORS.length], width: 2 },
      hovertemplate: `<b>${ticker}</b><br>%{x}<br>%{y:+.2f}%<extra></extra>`,
    };
  }).filter(Boolean);

  Plotly.react(chartDiv, traces, {
    ...PLOTLY_LAYOUT,
    margin: { t: 10, b: 40, l: 65, r: 20 },
    yaxis: { ...PLOTLY_LAYOUT.yaxis, ticksuffix: '%', zeroline: true, zerolinecolor: 'rgba(255,255,255,0.15)' },
    showlegend: true,
  }, { responsive: true, displayModeBar: false });
}

// ── Init ─────────────────────────────────────────────────────
async function init() {
  const resp = await fetch('/api/overview');
  overviewData = await resp.json();

  document.getElementById('cards-loading').style.display = 'none';

  const lastDate = Object.values(overviewData)[0]?.dates?.slice(-1)[0] || '';
  if (lastDate) {
    document.getElementById('last-updated').textContent = `Data as of ${lastDate}`;
  }

  renderCards();

  // Period buttons
  document.getElementById('period-btns').addEventListener('click', e => {
    const btn = e.target.closest('[data-period]');
    if (!btn) return;
    activePeriod = btn.dataset.period;
    document.querySelectorAll('#period-btns [data-period]').forEach(b => b.classList.toggle('active', b === btn));
    const selected = [...document.getElementById('compare-select').selectedOptions].map(o => o.value);
    if (selected.length) compareSelected();
  });

  // Compare button
  document.getElementById('btn-compare').addEventListener('click', compareSelected);

  // Clear button
  document.getElementById('btn-clear').addEventListener('click', () => {
    const select = document.getElementById('compare-select');
    [...select.options].forEach(o => o.selected = false);
    document.getElementById('compare-chart').style.display = 'none';
    document.getElementById('compare-placeholder').style.display = '';
    Plotly.purge('compare-chart');
  });

  // Sort buttons
  document.getElementById('sort-btns').addEventListener('click', e => {
    const btn = e.target.closest('[data-sort]');
    if (!btn) return;
    activeSort = btn.dataset.sort;
    document.querySelectorAll('#sort-btns [data-sort]').forEach(b => b.classList.toggle('active', b === btn));
    renderCards();
  });

  // Search
  document.getElementById('search-input').addEventListener('input', e => {
    searchQuery = e.target.value.trim();
    renderCards();
  });
}

document.addEventListener('DOMContentLoaded', init);
