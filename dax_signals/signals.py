"""Indicators and the trading rules built on them.

Every rule returns a position known at that day's close: 1 = in the stock,
0 = in cash. The backtest trades it at the *next* open.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import ta

WARMUP = 40  # days until every indicator has a value


def add_indicators(ohlcv: pd.DataFrame) -> pd.DataFrame:
    """Add all indicator columns to one stock's OHLCV data."""
    df = ohlcv.copy()
    close = df["Close"]
    df["SMA_20"] = ta.trend.sma_indicator(close, window=20)
    df["SMA_10"] = ta.trend.sma_indicator(close, window=10)
    df["EMA_26"] = ta.trend.ema_indicator(close, window=26)
    df["EMA_12"] = ta.trend.ema_indicator(close, window=12)
    df["RSI_10"] = ta.momentum.rsi(close, window=10)
    macd = ta.trend.MACD(close, window_slow=26, window_fast=12, window_sign=9)
    df["MACD"] = macd.macd()
    df["MACD_line"] = macd.macd_signal()
    bands = ta.volatility.BollingerBands(close, window=20, window_dev=2)
    df["BB_High"] = bands.bollinger_hband()
    df["BB_Low"] = bands.bollinger_lband()
    return df


def above(fast: pd.Series, slow: pd.Series) -> pd.Series:
    """Trend rule: hold the stock while ``fast`` is above ``slow``."""
    return (fast > slow).astype(int)


def enter_exit(enter: pd.Series, leave: pd.Series) -> pd.Series:
    """Mean-reversion rule: buy on ``enter``, keep until ``leave``."""
    state = pd.Series(np.nan, index=enter.index)
    state[enter] = 1
    state[leave] = 0
    return state.ffill().fillna(0).astype(int)


def positions(ohlcv: pd.DataFrame) -> pd.DataFrame:
    """Positions of all seven rules for one stock."""
    df = add_indicators(ohlcv)
    close = df["Close"]
    return pd.DataFrame({
        "SMA 20": above(close, df["SMA_20"]),
        "SMA 10": above(close, df["SMA_10"]),
        "EMA 26": above(close, df["EMA_26"]),
        "EMA 12": above(close, df["EMA_12"]),
        "MACD": above(df["MACD"], df["MACD_line"]),
        "Bollinger": enter_exit(close < df["BB_Low"], close > df["BB_High"]),
        "RSI 10": enter_exit(df["RSI_10"] < 25, df["RSI_10"] > 75),
    })
