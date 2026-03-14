import { OHLCV, TechnicalIndicators, MarketRegime, DivergenceSignal, PatternStrength, FibonacciLevels } from '@/types';
import { RSI, MACD, BollingerBands, EMA, ADX, ATR, SMA } from 'technicalindicators';

// ============ CORE INDICATORS ============

export function calculateIndicators(candles: OHLCV[]): TechnicalIndicators {
  if (candles.length < 50) {
    return { rsi: null, macd: null, bollingerBands: null, ema20: null, ema50: null, ema200: null, adx: null, atr: null };
  }
  const closes = candles.map(c => c.close);
  const highs = candles.map(c => c.high);
  const lows = candles.map(c => c.low);

  const rsiValues = RSI.calculate({ values: closes, period: 14 });
  const macdValues = MACD.calculate({ values: closes, fastPeriod: 12, slowPeriod: 26, signalPeriod: 9, SimpleMAOscillator: false, SimpleMASignal: false });
  const bbValues = BollingerBands.calculate({ period: 20, values: closes, stdDev: 2 });
  const ema20Values = EMA.calculate({ period: 20, values: closes });
  const ema50Values = EMA.calculate({ period: 50, values: closes });
  const ema200Values = candles.length >= 200 ? EMA.calculate({ period: 200, values: closes }) : [];
  const adxValues = ADX.calculate({ close: closes, high: highs, low: lows, period: 14 });
  const atrValues = ATR.calculate({ close: closes, high: highs, low: lows, period: 14 });

  const lastMACD = macdValues[macdValues.length - 1];
  const lastBB = bbValues[bbValues.length - 1];

  return {
    rsi: rsiValues[rsiValues.length - 1] ?? null,
    macd: lastMACD ? { line: lastMACD.MACD ?? 0, signal: lastMACD.signal ?? 0, histogram: lastMACD.histogram ?? 0 } : null,
    bollingerBands: lastBB ? { upper: lastBB.upper, middle: lastBB.middle, lower: lastBB.lower } : null,
    ema20: ema20Values[ema20Values.length - 1] ?? null,
    ema50: ema50Values[ema50Values.length - 1] ?? null,
    ema200: ema200Values[ema200Values.length - 1] ?? null,
    adx: adxValues[adxValues.length - 1]?.adx ?? null,
    atr: atrValues[atrValues.length - 1] ?? null,
  };
}

// ============ SUPPORT / RESISTANCE ============

export function findSupportResistance(candles: OHLCV[], lookback = 50): { support: number[]; resistance: number[] } {
  const support: number[] = [];
  const resistance: number[] = [];
  const slice = candles.slice(-lookback);

  for (let i = 2; i < slice.length - 2; i++) {
    const c = slice[i];
    if (c.low < slice[i - 1].low && c.low < slice[i - 2].low && c.low < slice[i + 1].low && c.low < slice[i + 2].low) {
      support.push(Math.round(c.low * 100) / 100);
    }
    if (c.high > slice[i - 1].high && c.high > slice[i - 2].high && c.high > slice[i + 1].high && c.high > slice[i + 2].high) {
      resistance.push(Math.round(c.high * 100) / 100);
    }
  }
  return {
    support: [...new Set(support)].sort((a, b) => b - a).slice(0, 5),
    resistance: [...new Set(resistance)].sort((a, b) => a - b).slice(0, 5),
  };
}

// ============ MARKET REGIME ============

export function detectMarketRegime(indicators: TechnicalIndicators, candles: OHLCV[]): MarketRegime {
  const { adx, bollingerBands, ema20, ema50, ema200, atr } = indicators;

  if (adx !== null && adx > 25 && ema20 !== null && ema50 !== null) {
    return 'trending';
  }

  if (bollingerBands && atr !== null) {
    const bbWidth = (bollingerBands.upper - bollingerBands.lower) / bollingerBands.middle;
    if (bbWidth < 0.02) return 'ranging';
  }

  if (atr !== null && candles.length > 20) {
    const avgAtr = candles.slice(-20).reduce((s, c) => s + (c.high - c.low), 0) / 20;
    if (atr > avgAtr * 1.5) return 'volatile';
  }

  if (adx !== null && adx < 20) return 'ranging';
  return 'trending';
}

// ============ DIVERGENCE DETECTION ============

export function detectDivergences(candles: OHLCV[], lookback = 30): DivergenceSignal[] {
  const signals: DivergenceSignal[] = [];
  if (candles.length < lookback + 14) return signals;

  const closes = candles.map(c => c.close);
  const lows = candles.map(c => c.low);
  const highs = candles.map(c => c.high);
  const rsiValues = RSI.calculate({ values: closes, period: 14 });

  const offset = closes.length - rsiValues.length;
  const recentCandles = candles.slice(-lookback);
  const recentRSI = rsiValues.slice(-lookback);

  // Find swing lows in price and RSI
  for (let i = 5; i < recentCandles.length - 1; i++) {
    const prevLow = Math.min(...lows.slice(Math.max(0, candles.length - lookback + i - 5), candles.length - lookback + i));
    const currLow = recentCandles[i].low;

    if (i > 5 && recentRSI[i] && recentRSI[i - 5]) {
      // Bullish divergence: price lower low, RSI higher low
      if (currLow < prevLow && recentRSI[i] > recentRSI[i - 5] && recentRSI[i] < 40) {
        signals.push({ type: 'bullish', indicator: 'RSI', strength: recentRSI[i] < 30 ? 'strong' : 'moderate' });
      }
    }

    const prevHigh = Math.max(...highs.slice(Math.max(0, candles.length - lookback + i - 5), candles.length - lookback + i));
    const currHigh = recentCandles[i].high;

    if (i > 5 && recentRSI[i] && recentRSI[i - 5]) {
      // Bearish divergence: price higher high, RSI lower high
      if (currHigh > prevHigh && recentRSI[i] < recentRSI[i - 5] && recentRSI[i] > 60) {
        signals.push({ type: 'bearish', indicator: 'RSI', strength: recentRSI[i] > 70 ? 'strong' : 'moderate' });
      }
    }
  }

  return signals.slice(-3); // Keep most recent
}

// ============ FIBONACCI ============

export function calculateFibonacci(candles: OHLCV[], lookback = 50): FibonacciLevels | null {
  if (candles.length < lookback) return null;
  const recent = candles.slice(-lookback);
  let swingHigh = -Infinity, swingLow = Infinity;
  let highIdx = 0, lowIdx = 0;

  recent.forEach((c, i) => {
    if (c.high > swingHigh) { swingHigh = c.high; highIdx = i; }
    if (c.low < swingLow) { swingLow = c.low; lowIdx = i; }
  });

  const r = (n: number) => Math.round(n * 100) / 100;
  const diff = swingHigh - swingLow;

  if (highIdx > lowIdx) {
    // Uptrend: fib retracement from low to high
    return {
      level_0: r(swingLow), level_236: r(swingHigh - diff * 0.236),
      level_382: r(swingHigh - diff * 0.382), level_500: r(swingHigh - diff * 0.5),
      level_618: r(swingHigh - diff * 0.618), level_786: r(swingHigh - diff * 0.786),
      level_1000: r(swingHigh), level_1272: r(swingHigh + diff * 0.272),
      level_1618: r(swingHigh + diff * 0.618),
    };
  } else {
    // Downtrend: fib retracement from high to low
    return {
      level_0: r(swingHigh), level_236: r(swingLow + diff * 0.236),
      level_382: r(swingLow + diff * 0.382), level_500: r(swingLow + diff * 0.5),
      level_618: r(swingLow + diff * 0.618), level_786: r(swingLow + diff * 0.786),
      level_1000: r(swingLow), level_1272: r(swingLow - diff * 0.272),
      level_1618: r(swingLow - diff * 0.618),
    };
  }
}

// ============ SESSION DETECTION ============

export function getCurrentSession(): { session: string; quality: number } {
  const now = new Date();
  const utcHour = now.getUTCHours();

  if (utcHour >= 13 && utcHour < 16) return { session: 'london_ny_overlap', quality: 100 };
  if (utcHour >= 8 && utcHour < 16) return { session: 'london', quality: 85 };
  if (utcHour >= 13 && utcHour < 21) return { session: 'newyork', quality: 80 };
  return { session: 'asian', quality: 50 };
}

// ============ TA SCORING ============

export function scoreTechnicals(indicators: TechnicalIndicators, direction: 'BUY' | 'SELL'): number {
  let score = 0;
  let factors = 0;

  if (indicators.rsi !== null) {
    factors++;
    if (direction === 'BUY' && indicators.rsi < 40) score += 1;
    else if (direction === 'BUY' && indicators.rsi < 50) score += 0.5;
    else if (direction === 'SELL' && indicators.rsi > 60) score += 1;
    else if (direction === 'SELL' && indicators.rsi > 50) score += 0.5;
  }

  if (indicators.macd) {
    factors++;
    if (direction === 'BUY' && indicators.macd.histogram > 0) score += 1;
    else if (direction === 'SELL' && indicators.macd.histogram < 0) score += 1;
    else score += 0.2;
  }

  if (indicators.ema20 !== null && indicators.ema50 !== null) {
    factors++;
    if (direction === 'BUY' && indicators.ema20 > indicators.ema50) score += 1;
    else if (direction === 'SELL' && indicators.ema20 < indicators.ema50) score += 1;
    else score += 0.1;
  }

  if (indicators.bollingerBands) {
    factors++;
    const price = indicators.ema20 || 0;
    if (direction === 'BUY' && price <= indicators.bollingerBands.lower) score += 1;
    else if (direction === 'SELL' && price >= indicators.bollingerBands.upper) score += 1;
    else score += 0.3;
  }

  return factors > 0 ? (score / factors) * 100 : 50;
}
