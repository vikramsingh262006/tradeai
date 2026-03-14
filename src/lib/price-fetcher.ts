import { Instrument, OHLCV, PriceQuote } from '@/types';

// ============ SYMBOL MAPS ============

// Twelve Data (fallback for forex/commodities — 8 req/min free)
const TWELVE_DATA_MAP: Record<string, string> = {
  XAUUSD: 'XAU/USD', USOIL: 'CL', EURUSD: 'EUR/USD', GBPUSD: 'GBP/USD',
  US30: 'DJI', NAS100: 'IXIC',
  BTCUSD: 'BTC/USD', ETHUSD: 'ETH/USD', LTCUSD: 'LTC/USD',
  SOLUSD: 'SOL/USD', XRPUSD: 'XRP/USD', DOTUSD: 'DOT/USD',
};

// Binance (crypto candles — NO KEY needed, 1200 req/min!)
const BINANCE_MAP: Record<string, string> = {
  BTCUSD: 'BTCUSDT', ETHUSD: 'ETHUSDT', LTCUSD: 'LTCUSDT',
  SOLUSD: 'SOLUSDT', XRPUSD: 'XRPUSDT', DOTUSD: 'DOTUSDT',
};

// Yahoo Finance (forex/commodities/indices — NO KEY needed!)
const YAHOO_MAP: Record<string, string> = {
  XAUUSD: 'GC=F', USOIL: 'CL=F', EURUSD: 'EURUSD=X', GBPUSD: 'GBPUSD=X',
  US30: 'YM=F', NAS100: 'NQ=F',
  BTCUSD: 'BTC-USD', ETHUSD: 'ETH-USD', LTCUSD: 'LTC-USD',
  SOLUSD: 'SOL-USD', XRPUSD: 'XRP-USD', DOTUSD: 'DOT-USD',
};

const TIMEFRAME_MAP: Record<string, string> = {
  '1min': '1min', '5min': '5min', '15min': '15min', '30min': '30min',
  '1h': '1h', '4h': '4h', '1day': '1day', '1week': '1week',
};

// Binance kline intervals
const BINANCE_TF: Record<string, string> = {
  '1min': '1m', '5min': '5m', '15min': '15m', '30min': '30m',
  '1h': '1h', '4h': '4h', '1day': '1d', '1week': '1w',
};

// Yahoo Finance intervals
const YAHOO_TF: Record<string, { interval: string; range: string }> = {
  '1min': { interval: '1m', range: '1d' },
  '5min': { interval: '5m', range: '5d' },
  '15min': { interval: '15m', range: '5d' },
  '30min': { interval: '30m', range: '1mo' },
  '1h': { interval: '1h', range: '1mo' },
  '4h': { interval: '1h', range: '3mo' }, // Yahoo doesn't have 4h, use 1h
  '1day': { interval: '1d', range: '6mo' },
  '1week': { interval: '1wk', range: '2y' },
};

const API_KEY = process.env.TWELVE_DATA_API_KEY || '';
const BASE = 'https://api.twelvedata.com';

// In-memory caches
const quoteCache: Record<string, { data: PriceQuote; expires: number }> = {};
const candleCache: Record<string, { data: OHLCV[]; expires: number }> = {};
const CACHE_TTL = 30_000;
const CANDLE_CACHE_TTL = 60_000;

function isCrypto(instrument: string): boolean {
  return !!BINANCE_MAP[instrument];
}

// ============ BINANCE API (FREE, NO KEY, 1200 req/min) ============

async function fetchBinanceCandles(instrument: string, timeframe: string, count = 200): Promise<OHLCV[]> {
  const symbol = BINANCE_MAP[instrument];
  if (!symbol) return [];
  const interval = BINANCE_TF[timeframe] || '1h';

  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${count}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];

    return data.map((k: any) => ({
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[5]),
      timestamp: Math.floor(k[0] / 1000), // Binance gives ms, convert to seconds
    }));
  } catch (e) {
    console.error(`Binance candle error for ${instrument}:`, e);
    return [];
  }
}

async function fetchBinanceQuote(instrument: string): Promise<PriceQuote | null> {
  const symbol = BINANCE_MAP[instrument];
  if (!symbol) return null;

  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    const data = await res.json();

    return {
      instrument: instrument as Instrument,
      price: parseFloat(data.lastPrice),
      change: parseFloat(data.priceChange),
      changePercent: parseFloat(data.priceChangePercent),
      high: parseFloat(data.highPrice),
      low: parseFloat(data.lowPrice),
      timestamp: data.closeTime,
    };
  } catch (e) {
    console.error(`Binance quote error for ${instrument}:`, e);
    return null;
  }
}

// ============ YAHOO FINANCE (FREE, NO KEY, NO LIMIT) ============

async function fetchYahooCandles(instrument: string, timeframe: string, count = 200): Promise<OHLCV[]> {
  const symbol = YAHOO_MAP[instrument];
  if (!symbol) return [];
  const tf = YAHOO_TF[timeframe] || YAHOO_TF['1h'];

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${tf.interval}&range=${tf.range}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) return [];
    const data = await res.json();

    const result = data?.chart?.result?.[0];
    if (!result || !result.timestamp || !result.indicators?.quote?.[0]) return [];

    const timestamps = result.timestamp;
    const quote = result.indicators.quote[0];
    const candles: OHLCV[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      if (quote.open[i] != null && quote.close[i] != null) {
        candles.push({
          open: quote.open[i],
          high: quote.high[i],
          low: quote.low[i],
          close: quote.close[i],
          volume: quote.volume[i] || 0,
          timestamp: timestamps[i],
        });
      }
    }

    // If 4h requested but we got 1h, aggregate
    if (timeframe === '4h' && candles.length > 0) {
      const aggregated: OHLCV[] = [];
      for (let i = 0; i < candles.length; i += 4) {
        const chunk = candles.slice(i, i + 4);
        if (chunk.length === 0) break;
        aggregated.push({
          open: chunk[0].open,
          high: Math.max(...chunk.map(c => c.high)),
          low: Math.min(...chunk.map(c => c.low)),
          close: chunk[chunk.length - 1].close,
          volume: chunk.reduce((s, c) => s + c.volume, 0),
          timestamp: chunk[0].timestamp,
        });
      }
      return aggregated.slice(-count);
    }

    return candles.slice(-count);
  } catch (e) {
    console.error(`Yahoo candle error for ${instrument}:`, e);
    return [];
  }
}

async function fetchYahooQuote(instrument: string): Promise<PriceQuote | null> {
  const symbol = YAHOO_MAP[instrument];
  if (!symbol) return null;

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) return null;
    const data = await res.json();

    const meta = data?.chart?.result?.[0]?.meta;
    if (!meta) return null;

    const prevClose = meta.chartPreviousClose || meta.previousClose || 0;
    const currentPrice = meta.regularMarketPrice || 0;

    return {
      instrument: instrument as Instrument,
      price: currentPrice,
      change: currentPrice - prevClose,
      changePercent: prevClose > 0 ? ((currentPrice - prevClose) / prevClose) * 100 : 0,
      high: meta.regularMarketDayHigh || currentPrice,
      low: meta.regularMarketDayLow || currentPrice,
      timestamp: Date.now(),
    };
  } catch (e) {
    console.error(`Yahoo quote error for ${instrument}:`, e);
    return null;
  }
}

// ============ TWELVE DATA (FALLBACK — 8 req/min) ============

async function fetchTwelveDataCandles(instrument: string, timeframe: string, count = 200): Promise<OHLCV[]> {
  if (!API_KEY) return [];
  try {
    const symbol = TWELVE_DATA_MAP[instrument] || instrument;
    const interval = TIMEFRAME_MAP[timeframe] || '1h';
    const res = await fetch(
      `${BASE}/time_series?symbol=${encodeURIComponent(symbol)}&interval=${interval}&outputsize=${count}&apikey=${API_KEY}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (data.code === 429 || data.code || !data.values) return [];
    return data.values.map((v: any) => ({
      open: parseFloat(v.open),
      high: parseFloat(v.high),
      low: parseFloat(v.low),
      close: parseFloat(v.close),
      volume: parseFloat(v.volume || '0'),
      timestamp: new Date(v.datetime).getTime() / 1000,
    })).reverse();
  } catch (e) {
    console.error(`TwelveData candle error for ${instrument}:`, e);
    return [];
  }
}

async function fetchTwelveDataQuote(instrument: string): Promise<PriceQuote | null> {
  if (!API_KEY) return null;
  try {
    const symbol = TWELVE_DATA_MAP[instrument] || instrument;
    const res = await fetch(`${BASE}/quote?symbol=${encodeURIComponent(symbol)}&apikey=${API_KEY}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.code === 429 || data.code || data.status === 'error') return null;
    return {
      instrument: instrument as Instrument,
      price: parseFloat(data.close || '0'),
      change: parseFloat(data.change || '0'),
      changePercent: parseFloat(data.percent_change || '0'),
      high: parseFloat(data.high || data.close || '0'),
      low: parseFloat(data.low || data.close || '0'),
      timestamp: data.timestamp ? data.timestamp * 1000 : Date.now(),
    };
  } catch (e) {
    return null;
  }
}

// ============ SMART ROUTING (picks best free API) ============

export async function fetchQuote(instrument: Instrument): Promise<PriceQuote | null> {
  const cached = quoteCache[instrument];
  if (cached && cached.expires > Date.now()) return cached.data;

  let quote: PriceQuote | null = null;

  // Crypto → Binance first (free, fast)
  if (isCrypto(instrument)) {
    quote = await fetchBinanceQuote(instrument);
  }

  // Forex/Commodities/Indices → Yahoo first
  if (!quote) {
    quote = await fetchYahooQuote(instrument);
  }

  // Fallback to Twelve Data
  if (!quote) {
    quote = await fetchTwelveDataQuote(instrument);
  }

  if (quote) {
    quoteCache[instrument] = { data: quote, expires: Date.now() + CACHE_TTL };
  }
  return quote || cached?.data || null;
}

export async function fetchMultiQuotes(instruments: Instrument[]): Promise<PriceQuote[]> {
  const results: PriceQuote[] = [];

  // Split into crypto and non-crypto
  const crypto = instruments.filter(i => isCrypto(i));
  const nonCrypto = instruments.filter(i => !isCrypto(i));

  // Fetch crypto via Binance (parallel, fast, free)
  const cryptoPromises = crypto.map(async (inst) => {
    const cached = quoteCache[inst];
    if (cached && cached.expires > Date.now()) return cached.data;
    const q = await fetchBinanceQuote(inst);
    if (q) { quoteCache[inst] = { data: q, expires: Date.now() + CACHE_TTL }; }
    return q;
  });

  // Fetch non-crypto via Yahoo (parallel, free)
  const nonCryptoPromises = nonCrypto.map(async (inst) => {
    const cached = quoteCache[inst];
    if (cached && cached.expires > Date.now()) return cached.data;
    const q = await fetchYahooQuote(inst);
    if (q) { quoteCache[inst] = { data: q, expires: Date.now() + CACHE_TTL }; }
    return q;
  });

  const allResults = await Promise.all([...cryptoPromises, ...nonCryptoPromises]);
  for (const q of allResults) {
    if (q) results.push(q);
  }

  console.log(`Fetched ${results.length} quotes (Binance: ${crypto.length}, Yahoo: ${nonCrypto.length})`);
  return results;
}

export async function fetchCandles(instrument: Instrument, timeframe: string, count = 200): Promise<OHLCV[]> {
  const cacheKey = `${instrument}_${timeframe}`;
  const cached = candleCache[cacheKey];
  if (cached && cached.expires > Date.now()) return cached.data;

  let candles: OHLCV[] = [];

  // Crypto → Binance first (free, 1200 req/min)
  if (isCrypto(instrument)) {
    candles = await fetchBinanceCandles(instrument, timeframe, count);
  }

  // Non-crypto or Binance failed → Yahoo Finance (free, no limit)
  if (candles.length === 0) {
    candles = await fetchYahooCandles(instrument, timeframe, count);
  }

  // Last resort → Twelve Data (8 req/min)
  if (candles.length === 0) {
    candles = await fetchTwelveDataCandles(instrument, timeframe, count);
  }

  if (candles.length > 0) {
    candleCache[cacheKey] = { data: candles, expires: Date.now() + CANDLE_CACHE_TTL };
    console.log(`Candles for ${instrument} ${timeframe}: ${candles.length} bars`);
  }
  return candles;
}

export async function fetchDXY(): Promise<{ price: number; change: number } | null> {
  try {
    const eur = await fetchQuote('EURUSD' as Instrument);
    if (eur && eur.price > 0) {
      return { price: Math.round((1 / eur.price) * 10000) / 100, change: -eur.changePercent };
    }
    return null;
  } catch (e) {
    return null;
  }
}

export async function fetchTechnicalIndicator(
  instrument: Instrument, indicator: string, timeframe: string, params: Record<string, any> = {}
): Promise<any[]> {
  if (!API_KEY) return [];
  try {
    const symbol = TWELVE_DATA_MAP[instrument] || instrument;
    const interval = TIMEFRAME_MAP[timeframe] || '1h';
    const queryParams = new URLSearchParams({
      symbol, interval, apikey: API_KEY, outputsize: '100', ...params,
    });
    const res = await fetch(`${BASE}/${indicator}?${queryParams}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (data.code || !data.values) return [];
    return data.values.reverse();
  } catch (e) {
    return [];
  }
}
