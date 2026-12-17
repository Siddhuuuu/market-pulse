from typing import Optional
import structlog
from app.providers.base import MarketDataProvider, OHLCVBar, TickerInfo

logger = structlog.get_logger()


class ProviderChain(MarketDataProvider):
    """
    Tries providers in priority order.
    Falls back automatically on failure or exhaustion.
    Logs which provider served each request.
    """
    name = "chain"

    def __init__(self, providers: list[MarketDataProvider]):
        self.providers = providers
        self._last_provider: Optional[str] = None

    @property
    def last_provider(self) -> Optional[str]:
        return self._last_provider

    def is_available(self) -> bool:
        return any(p.is_available() for p in self.providers)

    def get_token_status(self) -> dict:
        return {
            "providers": [p.get_token_status() for p in self.providers],
            "last_provider": self._last_provider,
        }

    async def get_bars(self, symbol: str, limit: int = 50) -> list[OHLCVBar]:
        last_error = None
        for provider in self.providers:
            if not provider.is_available():
                logger.debug("provider.skipped", provider=provider.name, reason="no_tokens")
                continue
            try:
                result = await provider.get_bars(symbol, limit)
                if result:
                    self._last_provider = provider.name
                    logger.info(
                        "provider.served",
                        provider=provider.name,
                        symbol=symbol,
                        bars=len(result),
                    )
                    return result
            except Exception as e:
                last_error = e
                logger.warning(
                    "provider.failed",
                    provider=provider.name,
                    symbol=symbol,
                    error=str(e),
                )
                continue

        raise Exception(f"All providers exhausted for {symbol}. Last: {last_error}")

    async def get_snapshot(self, symbol: str) -> Optional[OHLCVBar]:
        last_error = None
        for provider in self.providers:
            if not provider.is_available():
                continue
            try:
                result = await provider.get_snapshot(symbol)
                if result:
                    self._last_provider = provider.name
                    return result
            except Exception as e:
                last_error = e
                logger.warning("provider.snapshot.failed", provider=provider.name, error=str(e))
                continue
        return None

    async def search_tickers(self, query: str) -> list[TickerInfo]:
        for provider in self.providers:
            if not provider.is_available():
                continue
            try:
                result = await provider.search_tickers(query)
                if result:
                    return result
            except Exception:
                continue
        return []

    async def get_historical(self, symbol: str, start: str, end: str) -> list[OHLCVBar]:
        """Get bars for a date range — used by backtester."""
        last_error = None
        for provider in self.providers:
            if not provider.is_available():
                continue
            try:
                if hasattr(provider, "get_historical"):
                    result = await provider.get_historical(symbol, start, end)
                    if result:
                        self._last_provider = provider.name
                        return result
                else:
                    result = await provider.get_bars(symbol, limit=730)
                    if result:
                        self._last_provider = provider.name
                        return result
            except Exception as e:
                last_error = e
                continue
        raise Exception(f"All providers exhausted for historical {symbol}. Last: {last_error}")


def build_provider_chain(settings) -> ProviderChain:
    """
    Build the provider chain from config.
    Priority: configured primaries first, yfinance last.
    Swap any provider in one line of config.
    """
    from app.providers.alpha_vantage import AlphaVantageProvider
    from app.providers.twelve_data import TwelveDataProvider
    from app.providers.yfinance_provider import YFinanceProvider

    providers: list[MarketDataProvider] = []

    if settings.ALPHA_VANTAGE_KEY:
        providers.append(AlphaVantageProvider(settings.ALPHA_VANTAGE_KEY))

    if settings.TWELVE_DATA_KEY:
        providers.append(TwelveDataProvider(settings.TWELVE_DATA_KEY))

    # yfinance always last — no key needed
    providers.append(YFinanceProvider())

    return ProviderChain(providers)
