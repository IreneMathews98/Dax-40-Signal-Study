# DAX 40 Signal Study

Do simple technical signals beat just holding the stock? This project tests seven common trading rules on 39 DAX stocks from February 2021 to February 2026, with trading costs and a buy-and-hold comparison.

**Short answer: no.** None of the seven rules beat buy and hold over this period.

| Strategy | Total return | Sharpe ratio | Max drawdown | Time invested |
|---|---:|---:|---:|---:|
| **Buy & hold** | **69.0 %** | **0.73** | **-24.1 %** | **100 %** |
| Bollinger bands | 43.8 % | 0.72 | -14.1 % | 48 % |
| RSI 10 | 32.8 % | 0.63 | -15.3 % | 43 % |
| MACD | 24.5 % | 0.60 | -13.7 % | 51 % |
| SMA 20 | 10.7 % | 0.30 | -17.4 % | 54 % |
| EMA 26 | 9.5 % | 0.28 | -17.7 % | 55 % |
| EMA 12 | 4.0 % | 0.14 | -17.8 % | 54 % |
| SMA 10 | 3.2 % | 0.12 | -17.0 % | 54 % |

Equal-weight average of all stocks, after 0.1 % cost per trade. The four moving-average rules are clearly worse than holding. For Bollinger, RSI and MACD, the risk-adjusted difference is too small to tell from chance.

The full analysis with charts is in [`Signal.ipynb`](Signal.ipynb).

## Run it

```bash
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
jupyter notebook Signal.ipynb
pytest                         # run the tests
```

The notebook uses the saved price file, so it needs no internet access. The optional news section does. For NewsAPI, set your own key first; never write it into the notebook:

```bash
export NEWS_API_KEY=your-key       # PowerShell: $env:NEWS_API_KEY="your-key"
```

## Website

The folder `docs/` holds an interactive website with four pages: Home, Signals, Study Index and Simulation. It runs entirely in the browser and needs no server program.

**Try it on your computer:**

```bash
python -m http.server 8000 --directory docs
```

Then open http://localhost:8000.

**Put it online for free:** in the repository, open Settings > Pages, choose "Deploy from a branch", then the branch `main` and the folder `/docs`.

- **Prices** come from `market.json` on the `live-data` branch, which the job "Update prices" renews. If they cannot be loaded, the site uses the saved study data and marks its signals as out of date.
- **News** is the file `docs/data/news.json`. It is not renewed automatically.
- **Signals** combine seven chart rules with news from the last 7 days. The weight of news can be set to none, equal or higher. In the backtest, following the chart rules did clearly worse than holding the stocks. The news part cannot be backtested yet, and company fundamentals are not included. The signals are not investment advice.
- **Original / Corrected** compares the first version of the calculations with the corrected one.

## Method

- Signals use the closing price and are traded at the **next day's open**, so no future data is used.
- Each buy and each sell costs 0.1 %. Profits are reinvested; cash earns nothing.
- The rules use common textbook settings and were not tuned on this data.
- The comparison with buy and hold uses a block bootstrap (resampling 20-day blocks) for 95 % intervals.
- Correlations use daily returns, not price levels.

## Structure

| Path | Content |
|---|---|
| `Signal.ipynb` | The analysis |
| `dax_signals/data.py` | Load, clean and download prices |
| `dax_signals/correlation.py` | Related stocks |
| `dax_signals/signals.py` | Indicators and trading rules |
| `dax_signals/backtest.py` | Backtest, costs, statistics |
| `dax_signals/news.py` | Optional headline sentiment |
| `docs/` | Website: `signals.js` (rules and backtests), `app.js` (pages), `index.html`, `style.css` |
| `tests/` | Tests, including one against look-ahead |
| `dax_40_historical_data_de40.csv` | Daily prices from Yahoo Finance |
| `Data manually downloaded from yahoo/` | 11 stocks since 2010, used to cross-check prices |

## Data notes

`load_prices` corrects two problems in the Yahoo file. The file itself is unchanged.

- **Placeholder days:** on 40 days most stocks have one flat price and zero volume. These days are dropped.
- **Continental:** prices before 10 September 2025 are on a different adjustment basis, which shows up as a false 25.6 % overnight drop. The second data source shows a drop of 2.1 %, and the earlier prices are rescaled to match.

Daimler Truck is missing because it was listed only in December 2021.

## Limits

The study covers recent DAX members only (survivorship bias), one five-year period, and no taxes. It is a learning project, not investment advice.
