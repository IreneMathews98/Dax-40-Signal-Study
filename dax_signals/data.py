"""Load, clean and refresh the DAX 40 price data."""
from __future__ import annotations

from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT / "dax_40_historical_data_de40.csv"
FIELDS = ["Open", "High", "Low", "Close", "Volume"]

COMPANIES = {
    "ADS.DE": "Adidas AG",
    "AIR.DE": "Airbus SE",
    "ALV.DE": "Allianz SE",
    "BAS.DE": "BASF SE",
    "BAYN.DE": "Bayer AG",
    "BEI.DE": "Beiersdorf AG",
    "BMW.DE": "BMW AG",
    "BNR.DE": "Brenntag SE",
    "CBK.DE": "Commerzbank AG",
    "CON.DE": "Continental AG",
    "DB1.DE": "Deutsche Börse AG",
    "DBK.DE": "Deutsche Bank AG",
    "DHL.DE": "DHL Group",
    "DTE.DE": "Deutsche Telekom AG",
    "DTG.DE": "Daimler Truck Holding AG",
    "ENR.DE": "Siemens Energy AG",
    "EOAN.DE": "E.ON SE",
    "FME.DE": "Fresenius Medical Care AG",
    "FRE.DE": "Fresenius SE & Co. KGaA",
    "G1A.DE": "GEA Group AG",
    "G24.DE": "Scout24 SE",
    "HEI.DE": "Heidelberg Materials AG",
    "HEN3.DE": "Henkel AG & Co. KGaA",
    "HNR1.DE": "Hannover Rück SE",
    "IFX.DE": "Infineon Technologies AG",
    "MBG.DE": "Mercedes-Benz Group AG",
    "MRK.DE": "Merck KGaA",
    "MTX.DE": "MTU Aero Engines AG",
    "MUV2.DE": "Munich Re",
    "PAH3.DE": "Porsche Automobil Holding SE",
    "QIA.DE": "Qiagen N.V.",
    "RHM.DE": "Rheinmetall AG",
    "RWE.DE": "RWE AG",
    "SAP.DE": "SAP SE",
    "SHL.DE": "Siemens Healthineers AG",
    "SIE.DE": "Siemens AG",
    "SY1.DE": "Symrise AG",
    "VNA.DE": "Vonovia SE",
    "VOW3.DE": "Volkswagen AG",
    "ZAL.DE": "Zalando SE",
}

# In the committed snapshot, Continental's prices before 2025-09-10 are on a
# different adjustment basis: the file shows 74.38 -> 55.36 (-25.6 %) overnight,
# while "Continental AG Stock Price History.csv" shows 56.54 -> 55.36 (-2.1 %).
# Everything before the break is rescaled by 56.54 / 74.38.
# Format: ticker -> (first correct date, close before the break per second source)
ADJUSTMENT_BREAKS = {"CON.DE": ("2025-09-10", 56.54)}


def load_prices(path: str | Path = SNAPSHOT, clean: bool = True) -> pd.DataFrame:
    """Return prices with (ticker, field) columns and a DatetimeIndex.

    Fields are read from the file's own header instead of being renamed by
    position, so Open and Close cannot be swapped.
    """
    prices = pd.read_csv(path, header=[0, 1], index_col=0, parse_dates=True)
    prices.index.name = "Date"
    prices.columns.names = ["Ticker", "Field"]
    prices = prices.sort_index()
    if clean:
        prices = drop_placeholder_days(prices)
        if Path(path).resolve() == SNAPSHOT:
            prices = fix_adjustment_breaks(prices)
    return prices


def drop_placeholder_days(prices: pd.DataFrame) -> pd.DataFrame:
    """Drop days on which most stocks have no real quote.

    Yahoo fills some missing sessions with one flat price and zero volume.
    Kept, they would count as trading days with a 0 % return. The move over a
    dropped day is not lost; it becomes part of the next day's return.
    """
    flat = field(prices, "High").eq(field(prices, "Low"))
    placeholder = flat & field(prices, "Volume").eq(0)
    return prices[placeholder.mean(axis=1) <= 0.5]


def fix_adjustment_breaks(prices: pd.DataFrame) -> pd.DataFrame:
    """Put prices before a known adjustment break on the current basis."""
    prices = prices.copy()
    for ticker, (first_good_day, true_close) in ADJUSTMENT_BREAKS.items():
        before = prices.index < pd.Timestamp(first_good_day)
        columns = [(ticker, f) for f in ("Open", "High", "Low", "Close")]
        factor = true_close / prices.loc[before, (ticker, "Close")].iloc[-1]
        prices.loc[before, columns] *= factor
    return prices


def field(prices: pd.DataFrame, name: str) -> pd.DataFrame:
    """One field (e.g. 'Close') for all tickers, one column per ticker."""
    return prices.xs(name, axis=1, level=1)


def download_prices(path: str | Path, period: str = "5y") -> pd.DataFrame:
    """Download fresh data from Yahoo Finance and save it to ``path``.

    Nothing is written unless at least 90 % of the tickers arrive, so a failed
    or partial download cannot overwrite good data.
    """
    import yfinance as yf

    prices = yf.download(
        list(COMPANIES), period=period, interval="1d",
        group_by="ticker", auto_adjust=True, threads=False,
    )
    # Drop stocks with more than 10 % missing days, then fill single gaps.
    prices = prices.dropna(thresh=int(len(prices) * 0.9), axis=1).ffill()
    tickers = prices.columns.get_level_values(0).unique()
    complete = [t for t in tickers if set(FIELDS) <= set(prices[t].columns)]
    if len(prices) == 0 or len(complete) < 0.9 * len(COMPANIES):
        raise RuntimeError(
            f"Only {len(complete)} of {len(COMPANIES)} tickers arrived; nothing saved."
        )
    prices = prices[complete]
    prices.to_csv(path)
    return prices
