#!/usr/bin/env python3
"""Refresh the live data of the DAX 40 Signal Study page.

  python3 update.py prices market.json    download prices and write the file
  python3 update.py check-news news.json  check the news file before publishing

If the download is incomplete or old, nothing is written, so the page keeps its
last good data. Uses only the Python standard library.
"""
import datetime as dt
import json
import sys
import time
import urllib.request
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

TICKERS = """ADS AIR ALV BAS BAYN BEI BMW BNR CBK CON DB1 DBK DHL DTE ENR EOAN FME FRE G1A G24
HEI HEN3 HNR1 IFX MBG MRK MTX MUV2 PAH3 QIA RHM RWE SAP SHL SIE SY1 VNA VOW3 ZAL""".split()
TICKERS = [t + ".DE" for t in TICKERS]
try:
    BERLIN = ZoneInfo("Europe/Berlin")
except Exception:  # Windows has no time zone data of its own; the PC's local time is used
    BERLIN = dt.datetime.now().astimezone().tzinfo
URL = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=5y&interval=1d"


def parse(raw):
    """Yahoo chart answer -> {date: (open, high, low, close)}, adjusted for dividends and splits."""
    result = raw["chart"]["result"][0]
    quote = result["indicators"]["quote"][0]
    adjusted = result["indicators"]["adjclose"][0]["adjclose"]
    rows = {}
    for i, stamp in enumerate(result["timestamp"]):
        o, h, l, c, volume = (quote[k][i] for k in ("open", "high", "low", "close", "volume"))
        if None in (o, h, l, c, adjusted[i]) or c <= 0:
            continue
        if h == l and not volume:
            continue  # placeholder: no real trading that day
        f = adjusted[i] / c
        day = dt.datetime.fromtimestamp(stamp, BERLIN).date().isoformat()
        rows[day] = tuple(round(x * f, 4) for x in (o, h, l, c))
    return rows


def download(ticker):
    request = urllib.request.Request(URL.format(ticker), headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30) as answer:
                return parse(json.load(answer))
        except Exception as error:
            if attempt == 2:
                print(f"{ticker}: {error}")
                return {}
            time.sleep(3 * (attempt + 1))


def build(rows, now):
    """Put all stocks on one calendar. Raises ValueError if the data is not good enough."""
    today = now.date().isoformat()
    if now.hour < 18:  # today's trading is not finished
        rows = {t: {d: r for d, r in x.items() if d != today} for t, x in rows.items()}
    rows = {t: x for t, x in rows.items() if len(x) > 200}
    missing = [t for t in TICKERS if t not in rows]
    if len(missing) > 4:
        raise ValueError(f"no usable data for {missing}")
    counts = {}
    for x in rows.values():
        for day in x:
            counts[day] = counts.get(day, 0) + 1
    dates = sorted(d for d, n in counts.items() if n >= len(rows) / 2)
    dates = [d for d in dates if d >= max(min(x) for x in rows.values())]
    age = (now.date() - dt.date.fromisoformat(dates[-1])).days
    if age > 6:
        raise ValueError(f"newest prices are {age} days old")
    prices, warnings = {}, [f"{t} is missing: was its ticker renamed?" for t in missing]
    for t in rows:
        x, last, columns = rows[t], None, {k: [] for k in "ohlc"}
        for d in dates:
            if d in x:
                row = x[d]
            else:  # single missing day: carry the last close forward
                row = (last,) * 4
            if last and abs(row[3] / last - 1) > 0.2:
                warnings.append(f"{t} {d} {row[3] / last - 1:+.1%}")
            last = row[3]
            for k, v in zip("ohlc", row):
                columns[k].append(v)
        prices[t] = columns
    return {"updated": now.isoformat(timespec="minutes"), "dates": dates, "p": prices}, warnings


def check_news(news, now):
    """Every item needs a date, a source, a link and known tickers."""
    problems = []
    if not news.get("items"):
        problems.append("no items")
    for i, a in enumerate(news.get("items", [])):
        age = (now.date() - dt.date.fromisoformat(a["date"])).days
        if not 0 <= age <= 14:
            problems.append(f"item {i}: date {a['date']} is outside the last 14 days")
        if set(a["tickers"]) - set(TICKERS):
            problems.append(f"item {i}: unknown ticker in {a['tickers']}")
        if a["tone"] not in ("positive", "neutral", "negative"):
            problems.append(f"item {i}: tone {a['tone']}")
        if urlparse(a["url"]).scheme != "https" or not a["source"]:
            problems.append(f"item {i}: needs a source and an https link")
        if not 20 <= len(a["text"]) <= 260:
            problems.append(f"item {i}: text has {len(a['text'])} characters, allowed are 20 to 260")
    return problems


def main():
    command, path = sys.argv[1:3] if len(sys.argv) > 2 else ("prices", "market.json")
    now = dt.datetime.now(BERLIN)
    if command == "check-news":
        with open(path, encoding="utf-8") as f:
            problems = check_news(json.load(f), now)
        sys.exit("\n".join(problems) if problems else print("news ok"))
    rows = {}
    for t in TICKERS:
        rows[t] = download(t)
        if len(rows) == 3 and not any(rows.values()):
            sys.exit("Yahoo Finance cannot be reached from here; nothing written.")
        time.sleep(0.3)
    try:
        data, warnings = build(rows, now)
    except ValueError as error:
        sys.exit(f"Nothing written: {error}")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"{len(data['p'])} stocks, {data['dates'][0]} to {data['dates'][-1]}")
    for w in warnings:
        print("check:", w)


if __name__ == "__main__":
    main()
