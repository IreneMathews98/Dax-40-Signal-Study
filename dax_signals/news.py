"""Headline sentiment. Optional: needs internet access and, for NewsAPI, a key."""
from __future__ import annotations

import os

import pandas as pd
import requests


def yahoo_news(ticker: str) -> list[dict]:
    """Latest Yahoo Finance headlines for a ticker (no key needed)."""
    import yfinance as yf

    items = [a.get("content") or {} for a in yf.Ticker(ticker).news or []]
    return [
        {"date": c.get("pubDate"), "title": c.get("title") or "", "text": c.get("summary") or ""}
        for c in items
    ]


def newsapi_news(company: str, limit: int = 20) -> list[dict]:
    """Headlines naming the company, from newsapi.org.

    Reads the key from the NEWS_API_KEY environment variable. Only titles are
    searched: a full-text search for "SAP" mostly returns unrelated articles.
    """
    key = os.environ.get("NEWS_API_KEY")
    if not key:
        raise RuntimeError("Set the NEWS_API_KEY environment variable (see README).")
    response = requests.get(
        "https://newsapi.org/v2/everything",
        params={"qInTitle": f'"{company}"', "language": "en",
                "sortBy": "publishedAt", "pageSize": limit},
        headers={"X-Api-Key": key},  # a header keeps the key out of URLs and logs
        timeout=15,
    )
    response.raise_for_status()
    return [
        {"date": a.get("publishedAt"), "title": a.get("title") or "",
         "text": a.get("description") or ""}
        for a in response.json().get("articles", [])
    ]


def label(score: float, threshold: float = 0.1) -> str:
    if score > threshold:
        return "positive"
    return "negative" if score < -threshold else "neutral"


def score_news(articles: list[dict]) -> pd.DataFrame:
    """Score each article from -1 to 1 with TextBlob.

    TextBlob is a general-English word list, not a finance model, so treat the
    scores as a rough first look.
    """
    from textblob import TextBlob

    table = pd.DataFrame(articles, columns=["date", "title", "text"])
    text = table["title"] + " " + table["text"]
    table["score"] = [TextBlob(t).sentiment.polarity for t in text]
    table["sentiment"] = table["score"].map(label)
    return table.drop(columns="text")
