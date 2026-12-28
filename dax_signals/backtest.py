"""Backtest: trade at the next open, pay costs, compare with buy and hold."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .data import field
from .signals import WARMUP, positions

DAYS = 252
COST = 0.001  # 0.1 % per buy or sell (fees + spread); an assumption
HOLD = "Buy & hold"


def daily_returns(position: pd.Series, open_: pd.Series, cost: float = COST) -> pd.Series:
    """Net daily returns of a 0/1 position.

    A signal from day t's close is traded at the open of t+1 and earns the
    open-to-open return from then on, so no future price is ever used.
    """
    held = position.shift(1).fillna(0)
    trades = held.diff().abs().fillna(held)
    open_to_open = open_.shift(-1) / open_ - 1
    return ((1 + held * open_to_open) * (1 - cost * trades) - 1).iloc[:-1]


def stock_returns(ohlcv: pd.DataFrame, cost: float = COST) -> pd.DataFrame:
    """Daily returns of every rule and buy & hold, all starting on one day."""
    pos = positions(ohlcv).iloc[WARMUP:]
    pos[HOLD] = 1
    open_ = ohlcv["Open"].iloc[WARMUP:]
    returns = pos.apply(lambda p: daily_returns(p, open_, cost))
    return returns.iloc[1:]  # nothing can be held on the first day


def all_returns(prices: pd.DataFrame, cost: float = COST) -> pd.DataFrame:
    """Daily returns with (ticker, strategy) columns."""
    tickers = field(prices, "Close").columns
    return pd.concat({t: stock_returns(prices[t], cost) for t in tickers}, axis=1)


def portfolio(returns: pd.DataFrame) -> pd.DataFrame:
    """Equal-weight average over all stocks, per strategy."""
    names = returns.columns.get_level_values(1).unique()
    return returns.T.groupby(level=1).mean().T[names]


def sharpe(returns):
    """Annualised Sharpe ratio (risk-free rate = 0; NaN if never invested)."""
    spread = returns.std()
    return returns.mean() / spread.where(spread > 0) * np.sqrt(DAYS)


def summary(returns: pd.DataFrame) -> pd.DataFrame:
    """Performance table, one row per strategy."""
    wealth = (1 + returns).cumprod()
    peak = wealth.cummax().clip(lower=1)
    return pd.DataFrame({
        "Total return": wealth.iloc[-1] - 1,
        "Return p.a.": wealth.iloc[-1] ** (DAYS / len(returns)) - 1,
        "Volatility": returns.std() * np.sqrt(DAYS),
        "Sharpe": sharpe(returns),
        "Max drawdown": (wealth / peak - 1).min(),
    })


def trade_stats(prices: pd.DataFrame) -> pd.DataFrame:
    """Average number of buys per stock and share of days invested."""
    rows = []
    for ticker in field(prices, "Close").columns:
        # The last signal has no next open to trade at.
        pos = positions(prices[ticker]).iloc[WARMUP:-1]
        buys = (pos.diff().fillna(pos) == 1).sum()
        rows.append(pd.DataFrame({"Buys per stock": buys, "Time invested": pos.mean()}))
    return pd.concat(rows).groupby(level=0, sort=False).mean()


def sharpe_difference(
    returns: pd.DataFrame, block: int = 20, draws: int = 5000, seed: int = 0
) -> pd.DataFrame:
    """Sharpe ratio minus buy & hold's, with a 95 % bootstrap interval.

    Whole blocks of days are resampled for all strategies together, which keeps
    both the short-term dependence and the link to the benchmark intact.
    """
    rng = np.random.default_rng(seed)
    values, n = returns.to_numpy(), len(returns)
    hold = returns.columns.get_loc(HOLD)
    results = np.empty((draws, values.shape[1]))
    for i in range(draws):
        starts = rng.integers(0, n, size=int(np.ceil(n / block)))
        days = ((starts[:, None] + np.arange(block)) % n).ravel()[:n]
        sample = values[days]
        ratio = sample.mean(axis=0) / sample.std(axis=0, ddof=1) * np.sqrt(DAYS)
        results[i] = ratio - ratio[hold]
    low, high = np.percentile(results, [2.5, 97.5], axis=0)
    actual = sharpe(returns)
    table = pd.DataFrame(
        {"Difference": actual - actual[HOLD], "Low": low, "High": high},
        index=returns.columns,
    )
    return table.drop(HOLD)
