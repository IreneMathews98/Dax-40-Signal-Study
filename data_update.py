import os
import pandas as pd
import yfinance as yf

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CLOSE_CSV = os.path.join(BASE_DIR, 'dax_40_close_prices.csv')
HIST_CSV  = os.path.join(BASE_DIR, 'dax_40_historical_data_de40.csv')

TICKERS = [
    "SIE.DE", "SAP.DE", "AIR.DE", "ALV.DE", "DTE.DE", "ENR.DE", "RHM.DE", "MUV2.DE",
    "DBK.DE", "MBG.DE", "IFX.DE", "MRK.DE", "DHL.DE", "BMW.DE", "SHL.DE", "EOAN.DE",
    "BAYN.DE", "HEI.DE", "CBK.DE", "BAS.DE", "RWE.DE", "DB1.DE", "DTG.DE", "HNR1.DE",
    "FRE.DE", "ADS.DE", "BEI.DE", "VOW3.DE", "MTX.DE", "VNA.DE", "CON.DE", "HEN3.DE",
    "FME.DE", "SY1.DE", "G1A.DE", "QIA.DE", "G24.DE", "BNR.DE", "ZAL.DE", "PAH3.DE"
]

print("Downloading DAX 40 data...")

data_de40 = None
try:
    data_de40 = yf.download(
        TICKERS,
        period="5y",
        interval="1d",
        threads=False,
        group_by='ticker',
        auto_adjust=True,
    )
    print(f"Downloaded data shape: {data_de40.shape}")
except Exception as e:
    print(f"Download failed: {e}")

if data_de40 is None or data_de40.empty:
    print("No data downloaded. Existing CSV files are unchanged.")
else:
    data_de40 = data_de40.dropna(thresh=len(data_de40) * 0.9, axis=1)
    data_de40 = data_de40.ffill()
    data_de40.to_csv(HIST_CSV)

    close_prices = pd.DataFrame()
    for t in TICKERS:
        if t in data_de40:
            close_prices[t] = data_de40[t]['Close']

    close_prices.to_csv(CLOSE_CSV)
    print(f"Saved {HIST_CSV}")
    print(f"Saved {CLOSE_CSV}")
    print("Update complete.")
