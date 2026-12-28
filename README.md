# Live price data

This branch holds only the automatic price data for the DAX 40 Signal Study.

- `market.json`: daily prices of 39 DAX stocks, written by the job "Update prices"
- `update.py`: downloads and checks the prices; if data is missing or old, the file is not changed

Source: Yahoo Finance. For learning purposes, not investment advice.
