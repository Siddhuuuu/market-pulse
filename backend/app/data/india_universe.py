"""
India market universe catalog:
- Indian benchmark & sectoral indices
- 25+ liquid Indian ETFs (with category + expense ratio metadata)
- Global / macro strip proxies
- Dynamic Nifty 500 + Nifty 50 CSV loader from niftyindices.com with static fallback
"""
import csv
import io
from typing import Any
import httpx
import structlog

logger = structlog.get_logger()

NIFTY500_CSV_URL = "https://www.niftyindices.com/IndexConstituent/ind_nifty500list.csv"
NIFTY50_CSV_URL = "https://www.niftyindices.com/IndexConstituent/ind_nifty50list.csv"

NIFTY_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/csv,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.niftyindices.com/",
}

INDICES: list[dict[str, Any]] = [
    {"symbol": "NIFTY50", "name": "Nifty 50", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^NSEI", "sector": "Broad Market"},
    {"symbol": "SENSEX", "name": "BSE Sensex", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^BSESN", "sector": "Broad Market"},
    {"symbol": "BANKNIFTY", "name": "Nifty Bank", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^NSEBANK", "sector": "Financial Services"},
    {"symbol": "NIFTYIT", "name": "Nifty IT", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXIT", "sector": "Information Technology"},
    {"symbol": "NIFTYPHARMA", "name": "Nifty Pharma", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXPHARMA", "sector": "Healthcare"},
    {"symbol": "NIFTYAUTO", "name": "Nifty Auto", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXAUTO", "sector": "Automobile and Auto Components"},
    {"symbol": "NIFTYFMCG", "name": "Nifty FMCG", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXFMCG", "sector": "Fast Moving Consumer Goods"},
    {"symbol": "NIFTYMETAL", "name": "Nifty Metal", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXMETAL", "sector": "Metals & Mining"},
    {"symbol": "NIFTYENERGY", "name": "Nifty Energy", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXENERGY", "sector": "Oil Gas & Consumable Fuels"},
    {"symbol": "NIFTYREALTY", "name": "Nifty Realty", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXREALTY", "sector": "Realty"},
    {"symbol": "NIFTYMEDIA", "name": "Nifty Media", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXMEDIA", "sector": "Media Entertainment & Publication"},
    {"symbol": "NIFTYPSUBANK", "name": "Nifty PSU Bank", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^CNXPSUBANK", "sector": "Financial Services"},
    {"symbol": "NIFTYFIN", "name": "Nifty Financial Services", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "NIFTY_FIN_SERVICE.NS", "sector": "Financial Services"},
    {"symbol": "NIFTYMID50", "name": "Nifty Midcap 50", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^NSEMDCP50", "sector": "Broad Market"},
    {"symbol": "INDIAVIX", "name": "India VIX", "exchange": "INDEX", "asset_type": "INDEX", "yf_symbol": "^INDIAVIX", "sector": "Volatility"},
]

ETFS: list[dict[str, Any]] = [
    {"symbol": "NIFTYBEES", "name": "Nippon India ETF Nifty 50 BeES", "etf_category": "Broad Market", "expense_ratio": 0.04},
    {"symbol": "JUNIORBEES", "name": "Nippon India ETF Nifty Next 50 Junior BeES", "etf_category": "Broad Market", "expense_ratio": 0.15},
    {"symbol": "SETFNIF50", "name": "SBI Nifty 50 ETF", "etf_category": "Broad Market", "expense_ratio": 0.07},
    {"symbol": "UTINIFTETF", "name": "UTI Nifty 50 ETF", "etf_category": "Broad Market", "expense_ratio": 0.05},
    {"symbol": "MID150BEES", "name": "Nippon India ETF Nifty Midcap 150", "etf_category": "Broad Market", "expense_ratio": 0.21},
    {"symbol": "HDFCSML250", "name": "HDFC Nifty Smallcap 250 ETF", "etf_category": "Broad Market", "expense_ratio": 0.20},
    {"symbol": "BANKBEES", "name": "Nippon India ETF Nifty Bank BeES", "etf_category": "Sectoral", "expense_ratio": 0.19},
    {"symbol": "PSUBNKBEES", "name": "Nippon India ETF Nifty PSU Bank BeES", "etf_category": "Sectoral", "expense_ratio": 0.49},
    {"symbol": "ITBEES", "name": "Nippon India ETF Nifty IT", "etf_category": "Sectoral", "expense_ratio": 0.22},
    {"symbol": "PHARMABEES", "name": "Nippon India ETF Nifty Pharma", "etf_category": "Sectoral", "expense_ratio": 0.22},
    {"symbol": "AUTOBEES", "name": "Nippon India ETF Nifty Auto", "etf_category": "Sectoral", "expense_ratio": 0.22},
    {"symbol": "FMCGIETF", "name": "ICICI Prudential Nifty FMCG ETF", "etf_category": "Sectoral", "expense_ratio": 0.20},
    {"symbol": "METALBEES", "name": "Mirae Asset Nifty Metal ETF", "etf_category": "Sectoral", "expense_ratio": 0.30},
    {"symbol": "CONSUMBEES", "name": "Nippon India ETF Nifty India Consumption", "etf_category": "Thematic", "expense_ratio": 0.30},
    {"symbol": "INFRABEES", "name": "Nippon India ETF Nifty Infrastructure", "etf_category": "Thematic", "expense_ratio": 0.90},
    {"symbol": "CPSEETF", "name": "CPSE ETF", "etf_category": "Thematic", "expense_ratio": 0.05},
    {"symbol": "ICICIB22", "name": "BHARAT 22 ETF", "etf_category": "Thematic", "expense_ratio": 0.07},
    {"symbol": "MOM100", "name": "Motilal Oswal Nifty Midcap 100 ETF", "etf_category": "Broad Market", "expense_ratio": 0.20},
    {"symbol": "MON100", "name": "Motilal Oswal Nasdaq 100 ETF", "etf_category": "International", "expense_ratio": 0.58},
    {"symbol": "MAFANG", "name": "Mirae Asset NYSE FANG+ ETF", "etf_category": "International", "expense_ratio": 0.66},
    {"symbol": "GOLDBEES", "name": "Nippon India ETF Gold BeES", "etf_category": "Gold & Silver", "expense_ratio": 0.79},
    {"symbol": "SILVERBEES", "name": "Nippon India Silver ETF", "etf_category": "Gold & Silver", "expense_ratio": 0.56},
    {"symbol": "LIQUIDBEES", "name": "Nippon India ETF Nifty 1D Rate Liquid BeES", "etf_category": "Debt & Liquid", "expense_ratio": 0.69},
    {"symbol": "GILT5YBEES", "name": "Nippon India ETF Nifty 5 yr Benchmark G-Sec", "etf_category": "Debt & Liquid", "expense_ratio": 0.11},
    {"symbol": "LTGILTBEES", "name": "Nippon India ETF Nifty 8-13 yr G-Sec Long Term", "etf_category": "Debt & Liquid", "expense_ratio": 0.10},
]

MACRO: list[dict[str, Any]] = [
    {"symbol": "SP500", "name": "S&P 500", "exchange": "GLOBAL", "asset_type": "INDEX", "yf_symbol": "^GSPC", "sector": "Global Equity"},
    {"symbol": "NASDAQ100", "name": "Nasdaq 100", "exchange": "GLOBAL", "asset_type": "INDEX", "yf_symbol": "^NDX", "sector": "Global Equity"},
    {"symbol": "USDINR", "name": "USD / INR", "exchange": "GLOBAL", "asset_type": "FX", "yf_symbol": "INR=X", "sector": "Currency"},
    {"symbol": "GOLD", "name": "Gold Futures", "exchange": "GLOBAL", "asset_type": "COMMODITY", "yf_symbol": "GC=F", "sector": "Precious Metals"},
    {"symbol": "SILVER", "name": "Silver Futures", "exchange": "GLOBAL", "asset_type": "COMMODITY", "yf_symbol": "SI=F", "sector": "Precious Metals"},
    {"symbol": "CRUDE", "name": "WTI Crude Oil", "exchange": "GLOBAL", "asset_type": "COMMODITY", "yf_symbol": "CL=F", "sector": "Energy"},
    {"symbol": "US10Y", "name": "US 10Y Treasury Yield", "exchange": "GLOBAL", "asset_type": "INDEX", "yf_symbol": "^TNX", "sector": "Rates"},
    {"symbol": "BTC", "name": "Bitcoin USD", "exchange": "GLOBAL", "asset_type": "CRYPTO", "yf_symbol": "BTC-USD", "sector": "Crypto"},
    {"symbol": "ETH", "name": "Ethereum USD", "exchange": "GLOBAL", "asset_type": "CRYPTO", "yf_symbol": "ETH-USD", "sector": "Crypto"},
]

# Reliable static fallback: Full Nifty 50 + 50 liquid NSE large/mid-caps (100 equities)
STATIC_FALLBACK_EQUITIES: list[tuple[str, str, str, bool]] = [
    # (symbol, name, sector, is_nifty50)
    ("RELIANCE", "Reliance Industries Ltd.", "Oil Gas & Consumable Fuels", True),
    ("TCS", "Tata Consultancy Services Ltd.", "Information Technology", True),
    ("HDFCBANK", "HDFC Bank Ltd.", "Financial Services", True),
    ("BHARTIARTL", "Bharti Airtel Ltd.", "Telecommunication", True),
    ("ICICIBANK", "ICICI Bank Ltd.", "Financial Services", True),
    ("INFY", "Infosys Ltd.", "Information Technology", True),
    ("SBIN", "State Bank of India", "Financial Services", True),
    ("HINDUNILVR", "Hindustan Unilever Ltd.", "Fast Moving Consumer Goods", True),
    ("ITC", "ITC Ltd.", "Fast Moving Consumer Goods", True),
    ("LT", "Larsen & Toubro Ltd.", "Construction", True),
    ("BAJFINANCE", "Bajaj Finance Ltd.", "Financial Services", True),
    ("HCLTECH", "HCL Technologies Ltd.", "Information Technology", True),
    ("MARUTI", "Maruti Suzuki India Ltd.", "Automobile and Auto Components", True),
    ("SUNPHARMA", "Sun Pharmaceutical Industries Ltd.", "Healthcare", True),
    ("KOTAKBANK", "Kotak Mahindra Bank Ltd.", "Financial Services", True),
    ("AXISBANK", "Axis Bank Ltd.", "Financial Services", True),
    ("M&M", "Mahindra & Mahindra Ltd.", "Automobile and Auto Components", True),
    ("ULTRACEMCO", "UltraTech Cement Ltd.", "Construction Materials", True),
    ("NTPC", "NTPC Ltd.", "Power", True),
    ("TITAN", "Titan Company Ltd.", "Consumer Durables", True),
    ("ONGC", "Oil & Natural Gas Corporation Ltd.", "Oil Gas & Consumable Fuels", True),
    ("ADANIENT", "Adani Enterprises Ltd.", "Metals & Mining", True),
    ("ADANIPORTS", "Adani Ports and Special Economic Zone Ltd.", "Services", True),
    ("WIPRO", "Wipro Ltd.", "Information Technology", True),
    ("POWERGRID", "Power Grid Corporation of India Ltd.", "Power", True),
    ("BAJAJFINSV", "Bajaj Finserv Ltd.", "Financial Services", True),
    ("COALINDIA", "Coal India Ltd.", "Oil Gas & Consumable Fuels", True),
    ("JSWSTEEL", "JSW Steel Ltd.", "Metals & Mining", True),
    ("TATAMOTORS", "Tata Motors Ltd.", "Automobile and Auto Components", True),
    ("TATASTEEL", "Tata Steel Ltd.", "Metals & Mining", True),
    ("ASIANPAINT", "Asian Paints Ltd.", "Consumer Durables", True),
    ("NESTLEIND", "Nestle India Ltd.", "Fast Moving Consumer Goods", True),
    ("TECHM", "Tech Mahindra Ltd.", "Information Technology", True),
    ("GRASIM", "Grasim Industries Ltd.", "Construction Materials", True),
    ("HINDALCO", "Hindalco Industries Ltd.", "Metals & Mining", True),
    ("BEL", "Bharat Electronics Ltd.", "Capital Goods", True),
    ("TRENT", "Trent Ltd.", "Consumer Services", True),
    ("BAJAJ-AUTO", "Bajaj Auto Ltd.", "Automobile and Auto Components", True),
    ("SBILIFE", "SBI Life Insurance Company Ltd.", "Financial Services", True),
    ("HDFCLIFE", "HDFC Life Insurance Company Ltd.", "Financial Services", True),
    ("CIPLA", "Cipla Ltd.", "Healthcare", True),
    ("DRREDDY", "Dr. Reddy's Laboratories Ltd.", "Healthcare", True),
    ("APOLLOHOSP", "Apollo Hospitals Enterprise Ltd.", "Healthcare", True),
    ("EICHERMOT", "Eicher Motors Ltd.", "Automobile and Auto Components", True),
    ("HEROMOTOCO", "Hero MotoCorp Ltd.", "Automobile and Auto Components", True),
    ("TATACONSUM", "Tata Consumer Products Ltd.", "Fast Moving Consumer Goods", True),
    ("INDUSINDBK", "IndusInd Bank Ltd.", "Financial Services", True),
    ("SHRIRAMFIN", "Shriram Finance Ltd.", "Financial Services", True),
    ("JIOFIN", "Jio Financial Services Ltd.", "Financial Services", True),
    ("ETERNAL", "Eternal Ltd.", "Consumer Services", True),
    # Top 50 additional liquid NSE Nifty 500 names
    ("HAL", "Hindustan Aeronautics Ltd.", "Capital Goods", False),
    ("DMART", "Avenue Supermarts Ltd.", "Consumer Services", False),
    ("VBL", "Varun Beverages Ltd.", "Fast Moving Consumer Goods", False),
    ("SIEMENS", "Siemens Ltd.", "Capital Goods", False),
    ("ABB", "ABB India Ltd.", "Capital Goods", False),
    ("DLF", "DLF Ltd.", "Realty", False),
    ("INDIGO", "InterGlobe Aviation Ltd.", "Services", False),
    ("PIDILITIND", "Pidilite Industries Ltd.", "Chemicals", False),
    ("AMBUJACEM", "Ambuja Cements Ltd.", "Construction Materials", False),
    ("VEDL", "Vedanta Ltd.", "Metals & Mining", False),
    ("GAIL", "GAIL (India) Ltd.", "Oil Gas & Consumable Fuels", False),
    ("IOC", "Indian Oil Corporation Ltd.", "Oil Gas & Consumable Fuels", False),
    ("BPCL", "Bharat Petroleum Corporation Ltd.", "Oil Gas & Consumable Fuels", False),
    ("CHOLAFIN", "Cholamandalam Investment and Finance Company Ltd.", "Financial Services", False),
    ("BANKBARODA", "Bank of Baroda", "Financial Services", False),
    ("PNB", "Punjab National Bank", "Financial Services", False),
    ("CANBK", "Canara Bank", "Financial Services", False),
    ("PFC", "Power Finance Corporation Ltd.", "Financial Services", False),
    ("RECLTD", "REC Ltd.", "Financial Services", False),
    ("IRFC", "Indian Railway Finance Corporation Ltd.", "Financial Services", False),
    ("DIVISLAB", "Divi's Laboratories Ltd.", "Healthcare", False),
    ("TORNTPHARM", "Torrent Pharmaceuticals Ltd.", "Healthcare", False),
    ("LUPIN", "Lupin Ltd.", "Healthcare", False),
    ("MAXHEALTH", "Max Healthcare Institute Ltd.", "Healthcare", False),
    ("ZYDUSLIFE", "Zydus Lifesciences Ltd.", "Healthcare", False),
    ("TVSMOTOR", "TVS Motor Company Ltd.", "Automobile and Auto Components", False),
    ("MOTHERSON", "Samvardhana Motherson International Ltd.", "Automobile and Auto Components", False),
    ("BOSCHLTD", "Bosch Ltd.", "Automobile and Auto Components", False),
    ("HAVELLS", "Havells India Ltd.", "Consumer Durables", False),
    ("DIXON", "Dixon Technologies (India) Ltd.", "Consumer Durables", False),
    ("PERSISTENT", "Persistent Systems Ltd.", "Information Technology", False),
    ("COFORGE", "Coforge Ltd.", "Information Technology", False),
    ("LTIM", "LTIMindtree Ltd.", "Information Technology", False),
    ("MPHASIS", "Mphasis Ltd.", "Information Technology", False),
    ("TATAPOWER", "Tata Power Company Ltd.", "Power", False),
    ("ADANIPOWER", "Adani Power Ltd.", "Power", False),
    ("ADANIGREEN", "Adani Green Energy Ltd.", "Power", False),
    ("JSWENERGY", "JSW Energy Ltd.", "Power", False),
    ("CGPOWER", "CG Power and Industrial Solutions Ltd.", "Capital Goods", False),
    ("BHEL", "Bharat Heavy Electricals Ltd.", "Capital Goods", False),
    ("MAZDOCK", "Mazagon Dock Shipbuilders Ltd.", "Capital Goods", False),
    ("LODHA", "Macrotech Developers Ltd.", "Realty", False),
    ("GODREJPROP", "Godrej Properties Ltd.", "Realty", False),
    ("OBEROIRLTY", "Oberoi Realty Ltd.", "Realty", False),
    ("POLYCAB", "Polycab India Ltd.", "Capital Goods", False),
    ("CUMMINSIND", "Cummins India Ltd.", "Capital Goods", False),
    ("BRITANNIA", "Britannia Industries Ltd.", "Fast Moving Consumer Goods", False),
    ("DABUR", "Dabur India Ltd.", "Fast Moving Consumer Goods", False),
    ("MARICO", "Marico Ltd.", "Fast Moving Consumer Goods", False),
    ("COLPAL", "Colgate Palmolive (India) Ltd.", "Fast Moving Consumer Goods", False),
]

STATIC_SYMBOL_MAP: dict[str, str] = {
    **{i["symbol"]: i["yf_symbol"] for i in INDICES},
    **{e["symbol"]: f"{e['symbol']}.NS" for e in ETFS},
    **{m["symbol"]: m["yf_symbol"] for m in MACRO},
}


def resolve_yf_symbol(symbol: str) -> str:
    """Resolve canonical symbol to yfinance ticker synchronously (safe fallback)."""
    clean = symbol.strip().upper()
    if clean in STATIC_SYMBOL_MAP:
        return STATIC_SYMBOL_MAP[clean]
    if clean.endswith((".NS", ".BO")) or clean.startswith("^") or "=" in clean or "-" in clean:
        return clean
    return f"{clean}.NS"


async def _fetch_nifty_csv(url: str) -> list[dict[str, str]]:
    """Fetch and parse a Nifty Indices constituent CSV."""
    async with httpx.AsyncClient(timeout=15.0, headers=NIFTY_HEADERS, follow_redirects=True) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        text = resp.text.lstrip("\ufeff")
        reader = csv.DictReader(io.StringIO(text))
        rows = []
        for raw in reader:
            cleaned = {k.strip(): (v.strip() if isinstance(v, str) else v) for k, v in raw.items() if k}
            sym = cleaned.get("Symbol", "").upper()
            if sym and cleaned.get("Series", "EQ") in ("EQ", "BE", "BZ", ""):
                rows.append(cleaned)
        return rows


async def build_india_universe() -> list[dict[str, Any]]:
    """
    Build the full Indian market + macro instrument catalog.
    Fetches official Nifty 500 & Nifty 50 constituent CSVs with static fallback.
    """
    instruments_by_symbol: dict[str, dict[str, Any]] = {}

    nifty50_symbols: set[str] = set()
    try:
        n50_rows = await _fetch_nifty_csv(NIFTY50_CSV_URL)
        nifty50_symbols = {r["Symbol"].upper() for r in n50_rows if r.get("Symbol")}
        logger.info("universe.nifty50_fetched", count=len(nifty50_symbols))
    except Exception as e:
        logger.warning("universe.nifty50_fetch_failed", error=str(e))
        nifty50_symbols = {sym for sym, _, _, is_n50 in STATIC_FALLBACK_EQUITIES if is_n50}

    nifty500_rows: list[dict[str, str]] = []
    try:
        nifty500_rows = await _fetch_nifty_csv(NIFTY500_CSV_URL)
        logger.info("universe.nifty500_fetched", count=len(nifty500_rows))
    except Exception as e:
        logger.warning("universe.nifty500_fetch_failed", error=str(e))

    if nifty500_rows:
        for row in nifty500_rows:
            sym = row["Symbol"].upper()
            instruments_by_symbol[sym] = {
                "symbol": sym,
                "name": row.get("Company Name") or sym,
                "exchange": "NSE",
                "asset_type": "EQUITY",
                "yf_symbol": f"{sym}.NS",
                "isin": row.get("ISIN Code") or None,
                "sector": row.get("Industry") or None,
                "industry": row.get("Industry") or None,
                "etf_category": None,
                "expense_ratio": None,
                "aum_cr": None,
                "is_nifty50": sym in nifty50_symbols,
                "is_nifty500": True,
                "is_fno": sym in nifty50_symbols,
                "active": True,
            }
    else:
        for sym, name, sector, is_n50 in STATIC_FALLBACK_EQUITIES:
            instruments_by_symbol[sym] = {
                "symbol": sym,
                "name": name,
                "exchange": "NSE",
                "asset_type": "EQUITY",
                "yf_symbol": f"{sym}.NS",
                "isin": None,
                "sector": sector,
                "industry": sector,
                "etf_category": None,
                "expense_ratio": None,
                "aum_cr": None,
                "is_nifty50": is_n50,
                "is_nifty500": True,
                "is_fno": is_n50,
                "active": True,
            }

    # Add ETFs
    for etf in ETFS:
        sym = etf["symbol"]
        instruments_by_symbol[sym] = {
            "symbol": sym,
            "name": etf["name"],
            "exchange": "NSE",
            "asset_type": "ETF",
            "yf_symbol": f"{sym}.NS",
            "isin": None,
            "sector": etf["etf_category"],
            "industry": "Exchange Traded Fund",
            "etf_category": etf["etf_category"],
            "expense_ratio": etf["expense_ratio"],
            "aum_cr": None,
            "is_nifty50": False,
            "is_nifty500": False,
            "is_fno": False,
            "active": True,
        }

    # Add Indices
    for idx in INDICES:
        sym = idx["symbol"]
        instruments_by_symbol[sym] = {
            "symbol": sym,
            "name": idx["name"],
            "exchange": idx["exchange"],
            "asset_type": idx["asset_type"],
            "yf_symbol": idx["yf_symbol"],
            "isin": None,
            "sector": idx["sector"],
            "industry": "Market Index",
            "etf_category": None,
            "expense_ratio": None,
            "aum_cr": None,
            "is_nifty50": False,
            "is_nifty500": False,
            "is_fno": False,
            "active": True,
        }

    # Add Global / Macro strip
    for mac in MACRO:
        sym = mac["symbol"]
        instruments_by_symbol[sym] = {
            "symbol": sym,
            "name": mac["name"],
            "exchange": mac["exchange"],
            "asset_type": mac["asset_type"],
            "yf_symbol": mac["yf_symbol"],
            "isin": None,
            "sector": mac["sector"],
            "industry": mac["asset_type"].title(),
            "etf_category": None,
            "expense_ratio": None,
            "aum_cr": None,
            "is_nifty50": False,
            "is_nifty500": False,
            "is_fno": False,
            "active": True,
        }

    return list(instruments_by_symbol.values())
