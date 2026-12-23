import numpy as np
import pandas as pd
import pytest

from dax_signals import backtest, correlation, data, news, signals


@pytest.fixture(scope="module")
def prices():
    return data.load_prices()


def test_fields_are_not_swapped():
    """The first FME row in the file: open 54.10, close 54.01 or vice versa."""
    raw = pd.read_csv(data.SNAPSHOT, header=None, low_memory=False)
    fme = raw.loc[:, raw.iloc[0] == "FME.DE"]
    expected = dict(zip(fme.iloc[1], fme.iloc[3].astype(float)))
    loaded = data.load_prices(clean=False)["FME.DE"].iloc[0]
    assert loaded.to_dict() == pytest.approx(expected)


def test_cleaning(prices):
    raw = data.load_prices(clean=False)
    dropped = raw.index.difference(prices.index)
    assert pd.Timestamp("2025-09-22") in dropped  # flat, zero volume
    assert (data.field(raw, "Volume").loc[dropped] == 0).mean(axis=1).min() > 0.5
    move = prices["CON.DE"]["Close"].pct_change()
    assert move["2025-09-10"] == pytest.approx(55.36 / 56.54 - 1, abs=1e-3)
    # The correction must not touch other stocks or later days.
    pd.testing.assert_frame_equal(prices["SAP.DE"], raw["SAP.DE"].loc[prices.index])
    later = prices.loc["2025-09-10":, "CON.DE"]
    pd.testing.assert_frame_equal(later, raw["CON.DE"].loc[later.index])


def test_signal_is_traded_at_next_open():
    open_ = pd.Series([100.0, 100.0, 110.0, 99.0])
    position = pd.Series([1, 0, 0, 0])  # buy signal at the close of day 0 only
    free = backtest.daily_returns(position, open_, cost=0)
    assert free.tolist() == pytest.approx([0, 0.10, 0])
    paid = backtest.daily_returns(position, open_, cost=0.01)
    assert paid.tolist() == pytest.approx([0, 1.10 * 0.99 - 1, -0.01])


def test_no_lookahead(prices):
    """Changing the future must not change past positions."""
    stock = prices["SAP.DE"]
    changed = stock.copy()
    changed.iloc[600:] *= 3
    pd.testing.assert_frame_equal(
        signals.positions(stock).iloc[:600], signals.positions(changed).iloc[:600]
    )


def test_enter_exit_reacts_to_overshoot():
    """RSI 95 must exit too; the old 73-77 window skipped straight past it."""
    rsi = pd.Series([50, 10, 50, 95, 50])
    assert signals.enter_exit(rsi < 25, rsi > 75).tolist() == [0, 1, 1, 0, 0]


def test_buy_and_hold_matches_prices(prices):
    result = backtest.stock_returns(prices["SAP.DE"], cost=0)[backtest.HOLD]
    open_ = prices["SAP.DE"]["Open"].iloc[signals.WARMUP + 1:]
    assert (1 + result).prod() == pytest.approx(open_.iloc[-1] / open_.iloc[0])


def test_drawdown_counts_loss_from_first_day():
    table = backtest.summary(pd.DataFrame({"x": [-0.5, 0.0, 0.1]}))
    assert table.loc["x", "Max drawdown"] == pytest.approx(-0.5)


def test_correlation_uses_returns():
    """Two independent random walks with drift: levels correlate, returns don't."""
    rng = np.random.default_rng(1)
    days = pd.bdate_range("2020-01-01", periods=1000)
    close = pd.DataFrame(
        100 * np.exp(rng.normal(0.002, 0.01, (1000, 2)).cumsum(axis=0)), days, ["A", "B"]
    )
    assert close.corr().loc["A", "B"] > 0.9
    assert abs(correlation.return_correlation(close).loc["A", "B"]) < 0.1


def test_failed_download_keeps_old_file(tmp_path, monkeypatch):
    yf = pytest.importorskip("yfinance")
    target = tmp_path / "prices.csv"
    target.write_text("old")
    monkeypatch.setattr(yf, "download", lambda *a, **k: pd.DataFrame(
        columns=pd.MultiIndex.from_product([["SAP.DE"], data.FIELDS])))
    with pytest.raises(RuntimeError):
        data.download_prices(target)
    assert target.read_text() == "old"


def test_news(monkeypatch):
    monkeypatch.delenv("NEWS_API_KEY", raising=False)
    with pytest.raises(RuntimeError):
        news.newsapi_news("SAP")
    scored = news.score_news([
        {"date": None, "title": "Excellent, great results", "text": ""},
        {"date": None, "title": "Terrible, awful results", "text": ""},
    ])
    assert scored["sentiment"].tolist() == ["positive", "negative"]
    assert news.score_news([]).empty
