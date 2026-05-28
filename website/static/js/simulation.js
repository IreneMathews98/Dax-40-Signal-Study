'use strict';

const INITIAL_CASH = 5000;
const FEE_RATE     = 0.001;   // 0.1 %
const FEE_MIN      = 5.00;    // € 5 minimum per trade

const fmt    = (n, d = 2) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtEur = (n, d = 2) => '€ ' + fmt(n, d);

function calcFee(tradeValue) {
  return Math.round(Math.max(tradeValue * FEE_RATE, FEE_MIN) * 100) / 100;
}

let prices    = {};
let portfolio = { cash: INITIAL_CASH, initialCash: INITIAL_CASH, holdings: {}, history: [] };

// ── Persistence (server-side) ─────────────────────────────────
async function loadPortfolio() {
  const resp = await fetch('/api/portfolio');
  portfolio  = await resp.json();
}

async function savePortfolio() {
  await fetch('/api/portfolio', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(portfolio),
  });
}

async function resetPortfolio() {
  if (!confirm('Reset simulation and start over with €5,000?')) return;
  portfolio = { cash: INITIAL_CASH, initialCash: INITIAL_CASH, holdings: {}, history: [] };
  await savePortfolio();
  renderAll();
  showMsg('success', 'Portfolio reset — starting fresh with €5,000.');
}

// ── Prices ────────────────────────────────────────────────────
async function loadPrices() {
  document.getElementById('btn-refresh-prices').disabled = true;
  try {
    const resp = await fetch('/api/prices');
    prices     = await resp.json();
    renderAll();
  } finally {
    document.getElementById('btn-refresh-prices').disabled = false;
  }
}

// ── Calculations ──────────────────────────────────────────────
function holdingsValue() {
  return Object.entries(portfolio.holdings).reduce((sum, [ticker, h]) => {
    return sum + h.shares * (prices[ticker]?.price ?? h.avgCost);
  }, 0);
}

// ── Render: summary ───────────────────────────────────────────
function renderSummary() {
  const cash     = portfolio.cash;
  const holdings = holdingsValue();
  const total    = cash + holdings;
  const pnl      = total - portfolio.initialCash;
  const pnlPct   = pnl / portfolio.initialCash * 100;

  document.getElementById('summary-cash').textContent     = fmtEur(cash);
  document.getElementById('summary-holdings').textContent = fmtEur(holdings);
  document.getElementById('summary-total').textContent    = fmtEur(total);

  const pnlEl = document.getElementById('summary-pnl');
  pnlEl.textContent = (pnl >= 0 ? '+' : '') + fmtEur(pnl) +
                      ' (' + (pnl >= 0 ? '+' : '') + fmt(pnlPct) + '%)';
  pnlEl.className = 'fs-4 fw-bold ' + (pnl > 0 ? 'chg-positive' : pnl < 0 ? 'chg-negative' : '');
}

// ── Render: holdings table ────────────────────────────────────
function renderHoldings() {
  const tickers = Object.keys(portfolio.holdings);
  document.getElementById('holdings-count').textContent = tickers.length || '';

  const empty = document.getElementById('holdings-empty');
  const wrap  = document.getElementById('holdings-table-wrap');

  if (!tickers.length) {
    empty.style.display = '';
    wrap.style.display  = 'none';
    return;
  }
  empty.style.display = 'none';
  wrap.style.display  = '';

  const tbody = document.getElementById('holdings-tbody');
  tbody.innerHTML = '';

  tickers.forEach(ticker => {
    const h            = portfolio.holdings[ticker];
    const currentPrice = prices[ticker]?.price ?? h.avgCost;
    const value        = h.shares * currentPrice;
    const pnl          = (currentPrice - h.avgCost) * h.shares;
    const pnlPct       = (currentPrice - h.avgCost) / h.avgCost * 100;
    const cls          = pnl >= 0 ? 'chg-positive' : 'chg-negative';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="ps-3 text-accent fw-semibold">${ticker}</td>
      <td class="text-muted sim-company-cell">${ALL_COMPANIES[ticker] || ''}</td>
      <td class="text-end">${fmt(h.shares)}</td>
      <td class="text-end">${fmtEur(h.avgCost)}</td>
      <td class="text-end">${fmtEur(currentPrice)}</td>
      <td class="text-end fw-semibold">${fmtEur(value)}</td>
      <td class="text-end fw-semibold ${cls}">
        ${pnl >= 0 ? '+' : ''}${fmtEur(pnl)}<br>
        <small>${pnl >= 0 ? '+' : ''}${fmt(pnlPct)}%</small>
      </td>
      <td class="text-end pe-3">
        <button class="btn btn-sm btn-outline-danger py-0 px-2 sim-sell-all"
                data-ticker="${ticker}">Sell All</button>
      </td>`;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.sim-sell-all').forEach(btn =>
    btn.addEventListener('click', () => sellAll(btn.dataset.ticker))
  );
}

// ── Render: trade history ─────────────────────────────────────
function renderHistory() {
  const history = [...portfolio.history].reverse();
  document.getElementById('history-count').textContent = history.length || '';

  const empty = document.getElementById('history-empty');
  const wrap  = document.getElementById('history-table-wrap');

  if (!history.length) {
    empty.style.display = '';
    wrap.style.display  = 'none';
    return;
  }
  empty.style.display = 'none';
  wrap.style.display  = '';

  const tbody = document.getElementById('history-tbody');
  tbody.innerHTML = '';

  history.forEach(t => {
    const isBuy = t.action === 'buy';
    const tr    = document.createElement('tr');
    tr.innerHTML = `
      <td class="ps-3 text-muted small">${t.timestamp}</td>
      <td><span class="badge ${isBuy ? 'bg-success' : 'bg-danger'}">${t.action.toUpperCase()}</span></td>
      <td class="text-accent fw-semibold">${t.ticker}</td>
      <td class="text-muted small sim-company-cell">${ALL_COMPANIES[t.ticker] || ''}</td>
      <td class="text-end">${fmt(t.shares)}</td>
      <td class="text-end">${fmtEur(t.price)}</td>
      <td class="text-end text-warning small">${fmtEur(t.fee ?? 0)}</td>
      <td class="text-end fw-semibold">${fmtEur(t.total)}</td>
      <td class="text-end pe-3">${fmtEur(t.cashAfter)}</td>`;
    tbody.appendChild(tr);
  });
}

// ── Render: trade panel info ──────────────────────────────────
function updateTradeInfo() {
  const ticker = document.getElementById('trade-ticker').value;
  const shares = parseFloat(document.getElementById('trade-shares').value) || 0;
  const info   = prices[ticker];

  if (info) {
    const cls = info.change_pct >= 0 ? 'chg-positive' : 'chg-negative';
    document.getElementById('trade-price-info').innerHTML =
      `Current price: <strong>${fmtEur(info.price)}</strong> ` +
      `<span class="${cls}">${info.change_pct >= 0 ? '+' : ''}${fmt(info.change_pct)}%</span>`;
  } else {
    document.getElementById('trade-price-info').innerHTML =
      '<span class="text-muted small">Loading…</span>';
  }

  if (info && shares > 0) {
    const tradeVal = shares * info.price;
    const fee      = calcFee(tradeVal);
    document.getElementById('trade-cost-info').textContent =
      `Trade: ${fmtEur(tradeVal)}  +  fee: ${fmtEur(fee)}  =  ${fmtEur(tradeVal + fee)}`;
  } else {
    document.getElementById('trade-cost-info').textContent = '';
  }
}

function renderAll() {
  renderSummary();
  renderHoldings();
  renderHistory();
  updateTradeInfo();
}

// ── Feedback messages ─────────────────────────────────────────
function showMsg(type, text) {
  const isErr = type === 'error';
  const show  = document.getElementById(isErr ? 'trade-error'   : 'trade-success');
  const hide  = document.getElementById(isErr ? 'trade-success' : 'trade-error');
  show.textContent   = text;
  show.style.display = '';
  hide.style.display = 'none';
  clearTimeout(show._timer);
  show._timer = setTimeout(() => { show.style.display = 'none'; }, 5000);
}

// ── Trades ────────────────────────────────────────────────────
async function executeBuy(ticker, shares) {
  const info = prices[ticker];
  if (!info)         return showMsg('error', 'Price not available — try refreshing.');
  if (!(shares > 0)) return showMsg('error', 'Enter a valid number of shares.');

  const tradeValue = Math.round(shares * info.price * 100) / 100;
  const fee        = calcFee(tradeValue);
  const totalOut   = Math.round((tradeValue + fee) * 100) / 100;

  if (totalOut > portfolio.cash)
    return showMsg('error',
      `Not enough cash. Need ${fmtEur(totalOut)} (incl. ${fmtEur(fee)} fee), available ${fmtEur(portfolio.cash)}.`);

  portfolio.cash = Math.round((portfolio.cash - totalOut) * 100) / 100;

  // avgCost includes the fee so P&L reflects true breakeven
  const costPerShare = Math.round((totalOut / shares) * 100) / 100;
  if (portfolio.holdings[ticker]) {
    const h         = portfolio.holdings[ticker];
    const newShares = h.shares + shares;
    h.avgCost = Math.round(((h.avgCost * h.shares + totalOut) / newShares) * 100) / 100;
    h.shares  = Math.round(newShares * 10000) / 10000;
  } else {
    portfolio.holdings[ticker] = {
      shares:  Math.round(shares * 10000) / 10000,
      avgCost: costPerShare,
    };
  }

  portfolio.history.push({
    timestamp: new Date().toLocaleString('de-DE'),
    action: 'buy', ticker,
    shares:    Math.round(shares * 10000) / 10000,
    price:     info.price,
    fee,
    total:     totalOut,
    cashAfter: portfolio.cash,
  });

  await savePortfolio();
  renderAll();
  document.getElementById('trade-shares').value = '';
  showMsg('success',
    `Bought ${fmt(shares)} share(s) of ${ticker} at ${fmtEur(info.price)} — ` +
    `trade ${fmtEur(tradeValue)} + fee ${fmtEur(fee)} = ${fmtEur(totalOut)}.`);
}

async function executeSell(ticker, shares) {
  const info = prices[ticker];
  if (!info)         return showMsg('error', 'Price not available — try refreshing.');
  if (!(shares > 0)) return showMsg('error', 'Enter a valid number of shares.');

  const h = portfolio.holdings[ticker];
  if (!h || h.shares < shares - 0.00005)
    return showMsg('error',
      `Not enough shares. Holding ${fmt(h?.shares ?? 0)}, tried to sell ${fmt(shares)}.`);

  const tradeValue = Math.round(shares * info.price * 100) / 100;
  const fee        = calcFee(tradeValue);
  const netIn      = Math.round((tradeValue - fee) * 100) / 100;

  portfolio.cash = Math.round((portfolio.cash + netIn) * 100) / 100;
  h.shares       = Math.round((h.shares - shares) * 10000) / 10000;
  if (h.shares < 0.00005) delete portfolio.holdings[ticker];

  portfolio.history.push({
    timestamp: new Date().toLocaleString('de-DE'),
    action: 'sell', ticker,
    shares:    Math.round(shares * 10000) / 10000,
    price:     info.price,
    fee,
    total:     netIn,
    cashAfter: portfolio.cash,
  });

  await savePortfolio();
  renderAll();
  document.getElementById('trade-shares').value = '';
  showMsg('success',
    `Sold ${fmt(shares)} share(s) of ${ticker} at ${fmtEur(info.price)} — ` +
    `trade ${fmtEur(tradeValue)} − fee ${fmtEur(fee)} = ${fmtEur(netIn)}.`);
}

async function sellAll(ticker) {
  const h = portfolio.holdings[ticker];
  if (h) await executeSell(ticker, h.shares);
}

// ── Boot ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('btn-refresh-prices').addEventListener('click', loadPrices);
  document.getElementById('btn-reset').addEventListener('click', resetPortfolio);
  document.getElementById('trade-ticker').addEventListener('change', updateTradeInfo);
  document.getElementById('trade-shares').addEventListener('input', updateTradeInfo);

  document.getElementById('btn-buy').addEventListener('click', () => {
    executeBuy(
      document.getElementById('trade-ticker').value,
      parseFloat(document.getElementById('trade-shares').value)
    );
  });

  document.getElementById('btn-sell').addEventListener('click', () => {
    executeSell(
      document.getElementById('trade-ticker').value,
      parseFloat(document.getElementById('trade-shares').value)
    );
  });

  await loadPortfolio();
  renderAll();
  loadPrices();
});
