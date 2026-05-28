import os, math, requests, json
from datetime import datetime, timedelta
from flask import Flask, render_template, jsonify, request
import pandas as pd
import numpy as np
import ta
from textblob import TextBlob

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.dirname(BASE_DIR)

_CLOSE_CSV      = os.path.join(DATA_DIR, 'dax_40_close_prices.csv')
_HIST_CSV       = os.path.join(DATA_DIR, 'dax_40_historical_data_de40.csv')
_PORTFOLIO_FILE = os.path.join(DATA_DIR, 'portfolio.json')

_close_mtime = None
_hist_mtime  = None
close_prices    = None
historical_data = None


def _reload_if_changed():
    global close_prices, historical_data, _close_mtime, _hist_mtime
    cm = os.path.getmtime(_CLOSE_CSV)
    hm = os.path.getmtime(_HIST_CSV)
    if cm != _close_mtime or hm != _hist_mtime:
        close_prices    = pd.read_csv(_CLOSE_CSV, index_col=0, parse_dates=True)
        historical_data = pd.read_csv(_HIST_CSV,  index_col=0)
        _close_mtime, _hist_mtime = cm, hm


_reload_if_changed()

DAX_COMPANIES = {
    'ADS.DE': 'Adidas AG',
    'AIR.DE': 'Airbus SE',
    'ALV.DE': 'Allianz SE',
    'BAS.DE': 'BASF SE',
    'BAYN.DE': 'Bayer AG',
    'BEI.DE': 'Beiersdorf AG',
    'BMW.DE': 'BMW AG',
    'BNR.DE': 'Brenntag SE',
    'CBK.DE': 'Commerzbank AG',
    'CON.DE': 'Continental AG',
    'DB1.DE': 'Deutsche Boerse AG',
    'DBK.DE': 'Deutsche Bank AG',
    'DHL.DE': 'DHL Group',
    'DTE.DE': 'Deutsche Telekom AG',
    'DTG.DE': 'Daimler Truck AG',
    'ENR.DE': 'Siemens Energy AG',
    'EOAN.DE': 'E.ON SE',
    'FME.DE': 'Fresenius Medical Care',
    'FRE.DE': 'Fresenius SE',
    'G1A.DE': 'GEA Group AG',
    'G24.DE': 'Scout24 SE',
    'HEI.DE': 'Heidelberg Materials AG',
    'HEN3.DE': 'Henkel AG',
    'HNR1.DE': 'Hannover Rueck SE',
    'IFX.DE': 'Infineon Technologies AG',
    'MBG.DE': 'Mercedes-Benz Group AG',
    'MRK.DE': 'Merck KGaA',
    'MTX.DE': 'MTU Aero Engines AG',
    'MUV2.DE': 'Munich Re',
    'PAH3.DE': 'Porsche Automobil Holding',
    'QIA.DE': 'Qiagen NV',
    'RHM.DE': 'Rheinmetall AG',
    'RWE.DE': 'RWE AG',
    'SAP.DE': 'SAP SE',
    'SHL.DE': 'Siemens Healthineers AG',
    'SIE.DE': 'Siemens AG',
    'SY1.DE': 'Symrise AG',
    'VNA.DE': 'Vonovia SE',
    'VOW3.DE': 'Volkswagen AG',
    'ZAL.DE': 'Zalando SE',
}

NEWS_API_KEY = "9164e853fe3841dfaa2ba833f2aa2600"


def sentence_sentiment(text):
    """Return (avg_polarity, label) by averaging sentence-level TextBlob scores."""
    blob = TextBlob(str(text))
    sentences = blob.sentences
    if not sentences:
        return 0.0, 'Neutral'
    scores = [s.sentiment.polarity for s in sentences]
    avg = sum(scores) / len(scores)
    label = 'Positive' if avg > 0.05 else ('Negative' if avg < -0.05 else 'Neutral')
    return round(avg, 3), label


# ---------------------------------------------------------------------------
# Data helpers
# ---------------------------------------------------------------------------

def get_stock_ohlcv(ticker):
    cols = [c for c in historical_data.columns if c == ticker or c.startswith(ticker + '.')]
    if not cols:
        # Fallback: use close prices only
        if ticker not in close_prices.columns:
            return None
        cp = close_prices[[ticker]].copy().dropna()
        cp.columns = ['Close']
        cp['Open'] = cp['Close']
        cp['High'] = cp['Close']
        cp['Low'] = cp['Close']
        cp['Volume'] = 0
        cp['Date'] = cp.index
        cp = cp.reset_index(drop=True)
        return cp[['Date', 'Open', 'High', 'Low', 'Close', 'Volume']]

    data = historical_data[cols].copy().iloc[2:]
    data.columns = ['Close', 'High', 'Low', 'Open', 'Volume']
    for col in data.columns:
        data[col] = pd.to_numeric(data[col], errors='coerce')
    data.index = pd.to_datetime(data.index, errors='coerce')
    data = data.dropna(subset=['Close'])
    data['Date'] = data.index
    data = data.reset_index(drop=True)
    return data[['Date', 'Open', 'High', 'Low', 'Close', 'Volume']]


def calculate_indicators(data):
    close = data['Close']
    data['SMA_20'] = ta.trend.sma_indicator(close, window=20)
    data['SMA_10'] = ta.trend.sma_indicator(close, window=10)
    data['EMA_26'] = ta.trend.ema_indicator(close, window=26)
    data['EMA_12'] = ta.trend.ema_indicator(close, window=12)
    data['RSI'] = ta.momentum.rsi(close, window=10)
    macd_obj = ta.trend.MACD(close, window_slow=26, window_fast=12, window_sign=9)
    data['MACD'] = macd_obj.macd()
    data['MACD_signal'] = macd_obj.macd_signal()
    data['MACD_hist'] = macd_obj.macd_diff()
    bb_obj = ta.volatility.BollingerBands(close, window=20, window_dev=2)
    data['BB_High'] = bb_obj.bollinger_hband()
    data['BB_Mid'] = bb_obj.bollinger_mavg()
    data['BB_Low'] = bb_obj.bollinger_lband()
    return data


def _safe(series):
    return [None if (v != v or v is None) else round(float(v), 4) for v in series]


# ---------------------------------------------------------------------------
# Signal & PnL
# ---------------------------------------------------------------------------

def generate_signals(data, indicator):
    data = data.copy()
    data['Signal'] = 'Hold'
    close = data['Close']

    if indicator in ('SMA_20', 'SMA_10', 'EMA_26', 'EMA_12'):
        col = indicator.replace('_', '_')
        for i in range(1, len(data)):
            if close.iloc[i] > data[col].iloc[i]:
                data.at[data.index[i], 'Signal'] = 'Buy'
            elif close.iloc[i] < data[col].iloc[i]:
                data.at[data.index[i], 'Signal'] = 'Sell'
            else:
                data.at[data.index[i], 'Signal'] = data['Signal'].iloc[i - 1]

    elif indicator == 'MACD':
        for i in range(1, len(data)):
            if data['MACD'].iloc[i] > data['MACD_signal'].iloc[i]:
                data.at[data.index[i], 'Signal'] = 'Buy'
            elif data['MACD'].iloc[i] < data['MACD_signal'].iloc[i]:
                data.at[data.index[i], 'Signal'] = 'Sell'
            else:
                data.at[data.index[i], 'Signal'] = data['Signal'].iloc[i - 1]

    elif indicator == 'BB':
        tol_h = data['BB_High'].std() * 0.02
        tol_l = data['BB_Low'].std() * 0.02
        for i in range(1, len(data)):
            if math.isclose(close.iloc[i], data['BB_High'].iloc[i] + tol_h, abs_tol=tol_h):
                data.at[data.index[i], 'Signal'] = 'Sell'
            elif math.isclose(close.iloc[i], data['BB_Low'].iloc[i] - tol_l, abs_tol=tol_l):
                data.at[data.index[i], 'Signal'] = 'Buy'
            else:
                data.at[data.index[i], 'Signal'] = data['Signal'].iloc[i - 1]

    elif indicator == 'RSI':
        tol = 2
        for i in range(1, len(data)):
            if math.isclose(data['RSI'].iloc[i], 75, abs_tol=tol):
                data.at[data.index[i], 'Signal'] = 'Sell'
            elif math.isclose(data['RSI'].iloc[i], 25, abs_tol=tol):
                data.at[data.index[i], 'Signal'] = 'Buy'
            else:
                data.at[data.index[i], 'Signal'] = data['Signal'].iloc[i - 1]

    return data


def compute_pnl(data):
    data = data.copy()
    data['_chg'] = 0
    for i in range(1, len(data)):
        cur, prev = data['Signal'].iloc[i], data['Signal'].iloc[i - 1]
        if cur == 'Buy' and prev != 'Buy':
            data.at[data.index[i], '_chg'] = -1
        elif cur == 'Sell' and prev != 'Sell':
            data.at[data.index[i], '_chg'] = 1

    trans = data[data['_chg'] != 0].reset_index(drop=True)
    if trans.empty:
        return 0, [], [], [], [], []

    if trans['Signal'].iloc[0] != 'Buy':
        trans = trans.iloc[1:]
    if not trans.empty and trans['Signal'].iloc[-1] == 'Buy':
        trans = trans.iloc[:-1]
    if len(trans) < 2:
        return 0, [], [], [], [], []

    pairs, cum, running = [], [], 0.0
    buy_dates, buy_prices, sell_dates, sell_prices = [], [], [], []

    for i in range(0, len(trans) - 1, 2):
        b_date = str(trans['Date'].iloc[i])[:10]
        b_price = float(trans['Close'].iloc[i])
        s_date = str(trans['Date'].iloc[i + 1])[:10]
        s_price = float(trans['Close'].iloc[i + 1])
        profit = s_price - b_price
        running += profit
        buy_dates.append(b_date)
        buy_prices.append(round(b_price, 2))
        sell_dates.append(s_date)
        sell_prices.append(round(s_price, 2))
        cum.append({'date': s_date, 'cumulative': round(running, 2), 'profit': round(profit, 2)})

    net = running
    return net, buy_dates, buy_prices, sell_dates, sell_prices, cum


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route('/')
def home():
    return render_template('home.html', companies=DAX_COMPANIES)


@app.route('/simulation')
def simulation():
    return render_template('simulation.html', companies=DAX_COMPANIES)


@app.route('/api/prices')
def api_prices():
    _reload_if_changed()
    result = {}
    for ticker in close_prices.columns:
        if ticker not in DAX_COMPANIES:
            continue
        prices = close_prices[ticker].dropna()
        if len(prices) < 2:
            continue
        current = float(prices.iloc[-1])
        prev    = float(prices.iloc[-2])
        result[ticker] = {
            'name':       DAX_COMPANIES[ticker],
            'price':      round(current, 2),
            'change_pct': round((current - prev) / prev * 100, 2),
        }
    return jsonify(result)


_DEFAULT_PORTFOLIO = {'cash': 5000, 'initialCash': 5000, 'holdings': {}, 'history': []}

@app.route('/api/portfolio', methods=['GET'])
def get_portfolio():
    if os.path.exists(_PORTFOLIO_FILE):
        with open(_PORTFOLIO_FILE, 'r', encoding='utf-8') as f:
            return jsonify(json.load(f))
    return jsonify(_DEFAULT_PORTFOLIO)

@app.route('/api/portfolio', methods=['POST'])
def save_portfolio():
    data = request.get_json(force=True)
    with open(_PORTFOLIO_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    return jsonify({'ok': True})


@app.route('/study')
def study():
    ticker = request.args.get('ticker', 'SIE.DE')
    return render_template('study.html', companies=DAX_COMPANIES, selected=ticker)


@app.route('/api/overview')
def api_overview():
    _reload_if_changed()
    result = {}
    for ticker in close_prices.columns:
        if ticker not in DAX_COMPANIES:
            continue
        prices = close_prices[ticker].dropna()
        if len(prices) < 2:
            continue
        current = float(prices.iloc[-1])
        prev = float(prices.iloc[-2])
        change_pct = (current - prev) / prev * 100
        week_ago = float(prices.iloc[-6]) if len(prices) >= 6 else prev
        week_pct = (current - week_ago) / week_ago * 100
        result[ticker] = {
            'name': DAX_COMPANIES[ticker],
            'current': round(current, 2),
            'change_pct': round(change_pct, 2),
            'week_pct': round(week_pct, 2),
            'dates': [str(d.date()) for d in prices.index[-60:]],
            'prices': [round(float(p), 2) for p in prices.iloc[-60:]],
        }
    return jsonify(result)


@app.route('/api/compare')
def api_compare():
    _reload_if_changed()
    tickers = request.args.get('tickers', '').split(',')
    tickers = [t.strip() for t in tickers if t.strip() in close_prices.columns]
    if not tickers:
        return jsonify({})
    result = {}
    for t in tickers:
        prices = close_prices[t].dropna()
        result[t] = {
            'name': DAX_COMPANIES.get(t, t),
            'dates': [str(d.date()) for d in prices.index],
            'prices': [round(float(p), 2) for p in prices],
        }
    return jsonify(result)


@app.route('/api/stock/<ticker>')
def api_stock(ticker):
    _reload_if_changed()
    data = get_stock_ohlcv(ticker)
    if data is None:
        return jsonify({'error': f'No data for {ticker}'}), 404
    data = calculate_indicators(data)
    return jsonify({
        'dates': [str(d)[:10] for d in data['Date']],
        'open': _safe(data['Open']),
        'high': _safe(data['High']),
        'low': _safe(data['Low']),
        'close': _safe(data['Close']),
        'volume': [int(v) if v == v else 0 for v in data['Volume']],
        'sma_20': _safe(data['SMA_20']),
        'sma_10': _safe(data['SMA_10']),
        'ema_26': _safe(data['EMA_26']),
        'ema_12': _safe(data['EMA_12']),
        'rsi': _safe(data['RSI']),
        'macd': _safe(data['MACD']),
        'macd_signal': _safe(data['MACD_signal']),
        'macd_hist': _safe(data['MACD_hist']),
        'bb_high': _safe(data['BB_High']),
        'bb_mid': _safe(data['BB_Mid']),
        'bb_low': _safe(data['BB_Low']),
    })


@app.route('/api/signals/<ticker>/<indicator>')
def api_signals(ticker, indicator):
    _reload_if_changed()
    data = get_stock_ohlcv(ticker)
    if data is None:
        return jsonify({'error': 'No data'}), 404
    data = calculate_indicators(data)
    data = generate_signals(data, indicator)
    net, b_dates, b_prices, s_dates, s_prices, cum = compute_pnl(data)
    return jsonify({
        'net_profit': round(net, 2),
        'buy_dates': b_dates,
        'buy_prices': b_prices,
        'sell_dates': s_dates,
        'sell_prices': s_prices,
        'cumulative_pnl': cum,
    })


@app.route('/api/correlations/<ticker>')
def api_correlations(ticker):
    _reload_if_changed()
    if ticker not in close_prices.columns:
        return jsonify({'error': 'Ticker not found'}), 404

    def top5(df, t):
        if t not in df.columns:
            return []
        corr = df.corr()[t].drop(t).sort_values(ascending=False)
        return [{'ticker': k, 'name': DAX_COMPANIES.get(k, k), 'correlation': round(float(v), 3)}
                for k, v in corr.head(5).items()]

    last = close_prices.index[-1]
    cp_1y = close_prices[close_prices.index >= last - pd.DateOffset(years=1)]
    cp_1m = close_prices[close_prices.index >= last - pd.DateOffset(months=1)]

    return jsonify({
        'all_time': top5(close_prices, ticker),
        'one_year': top5(cp_1y, ticker),
        'one_month': top5(cp_1m, ticker),
    })


@app.route('/api/news/<ticker>')
def api_news(ticker):
    company = DAX_COMPANIES.get(ticker, ticker)
    articles = []

    # Try cached news first
    cache_path = os.path.join(DATA_DIR, 'news_extracted.csv')
    if os.path.exists(cache_path):
        try:
            news_df = pd.read_csv(cache_path)
            for _, row in news_df.head(15).iterrows():
                text = str(row.get('Content', row.get('text', '')))
                score, label = sentence_sentiment(text)
                articles.append({
                    'title': str(row.get('title', 'N/A')),
                    'date': str(row.get('publish_date', 'N/A')),
                    'sentiment': label,
                    'score': round(score, 3),
                    'preview': str(row.get('preview', text[:250])),
                })
            if articles:
                return jsonify({'articles': articles, 'company': company, 'source': 'cached'})
        except Exception:
            pass

    # Live NewsAPI fallback
    try:
        to_date = datetime.now()
        from_date = to_date - timedelta(days=14)
        resp = requests.get('https://newsapi.org/v2/everything', params={
            'q': company,
            'from': from_date.strftime('%Y-%m-%d'),
            'to': to_date.strftime('%Y-%m-%d'),
            'sortBy': 'relevancy',
            'language': 'en',
            'apiKey': NEWS_API_KEY,
            'pageSize': 15,
        }, timeout=10)
        data = resp.json()
        for art in data.get('articles', []):
            text = art.get('description', '') or art.get('title', '')
            score, label = sentence_sentiment(text)
            articles.append({
                'title': art.get('title', 'N/A'),
                'date': art.get('publishedAt', 'N/A')[:10],
                'sentiment': label,
                'score': round(score, 3),
                'preview': (art.get('description') or art.get('title', ''))[:300],
                'url': art.get('url', '#'),
            })
    except Exception as e:
        pass

    return jsonify({'articles': articles, 'company': company, 'source': 'live'})


if __name__ == '__main__':
    app.run(debug=True, port=5000)
