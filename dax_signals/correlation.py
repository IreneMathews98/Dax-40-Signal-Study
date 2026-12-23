"""Which stocks move together?"""
from __future__ import annotations

import pandas as pd

PERIODS = {
    "Full period": None,
    "1 year": pd.DateOffset(years=1),
    "5 months": pd.DateOffset(months=5),
    "1 month": pd.DateOffset(months=1),
}


def return_correlation(close: pd.DataFrame, lookback=None) -> pd.DataFrame:
    """Correlation of daily returns.

    Price *levels* must not be correlated: any two stocks that both trend look
    related even if their daily moves have nothing in common.
    """
    returns = close.pct_change().iloc[1:]
    if lookback is not None:
        returns = returns[returns.index > returns.index[-1] - lookback]
    return returns.corr()


def top_related(close: pd.DataFrame, ticker: str, n: int = 5) -> pd.DataFrame:
    """The n most correlated stocks for each period in PERIODS."""
    table = {}
    for label, lookback in PERIODS.items():
        ranked = return_correlation(close, lookback)[ticker].drop(ticker).nlargest(n)
        table[label] = [f"{t} ({r:.2f})" for t, r in ranked.items()]
    return pd.DataFrame(table, index=pd.RangeIndex(1, n + 1, name="Rank"))
