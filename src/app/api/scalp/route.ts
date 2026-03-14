import { NextRequest, NextResponse } from 'next/server';
import { fetchCandles } from '@/lib/price-fetcher';
import { calculateIndicators, findSupportResistance, detectMarketRegime, scoreTechnicals } from '@/lib/technical-analysis';
import { detectCandlePatterns, scorePatterns } from '@/lib/smc-engine';
import { Instrument, OHLCV, Timeframe } from '@/types';

const ALL_INSTRUMENTS: Instrument[] = [
  'XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD', 'US30', 'NAS100',
  'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD',
];

// ATR pip multipliers per instrument for scalp (very tight)
function getScalpParams(instrument: string, atr: number) {
  // Crypto and forex have different pip structures
  const isCrypto = ['BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD'].includes(instrument);
  const isForex = ['EURUSD', 'GBPUSD'].includes(instrument);
  const isGold = instrument === 'XAUUSD';
  const isOil = instrument === 'USOIL';
  const isIndex = ['US30', 'NAS100'].includes(instrument);

  // TP = 0.5-0.8x ATR, SL = 0.4-0.6x ATR for tight scalps
  let tpMult = 0.6;
  let slMult = 0.4;
  let minScore = 72; // Higher threshold for accuracy

  if (isGold) { tpMult = 0.7; slMult = 0.5; }
  if (isOil) { tpMult = 0.6; slMult = 0.4; }
  if (isForex) { tpMult = 0.5; slMult = 0.35; minScore = 70; }
  if (isCrypto) { tpMult = 0.5; slMult = 0.35; minScore = 70; }
  if (isIndex) { tpMult = 0.7; slMult = 0.5; }

  return { tpMult, slMult, minScore };
}

interface ScalpSignal {
  instrument: string;
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  confidence: number;
  riskReward: number;
  holdTime: string;
  reasoning: string;
  taScore: number;
  momentum: string;
  regime: string;
  timestamp: string;
}

function analyzeForScalp(instrument: string, candles: OHLCV[]): ScalpSignal | null {
  if (candles.length < 30) return null;

  const indicators = calculateIndicators(candles);
  const { support, resistance } = findSupportResistance(candles);
  const regime = detectMarketRegime(indicators, candles);
  const patterns = detectCandlePatterns(candles, { support, resistance });

  const currentPrice = candles[candles.length - 1].close;
  const prevClose = candles[candles.length - 2].close;
  const prevPrevClose = candles[candles.length - 3].close;

  // ATR for volatility-based TP/SL
  const atr = indicators.atr || (currentPrice * 0.001);

  // Skip if market is volatile (too risky for scalp)
  if (regime === 'volatile') return null;

  // ========= STRICT SCALP CRITERIA =========
  let buyScore = 0;
  let sellScore = 0;
  const reasons: string[] = [];

  // 1. RSI oversold/overbought (strong)
  if (indicators.rsi !== null) {
    if (indicators.rsi < 30) { buyScore += 4; reasons.push(`RSI oversold (${indicators.rsi.toFixed(1)})`); }
    else if (indicators.rsi < 38) { buyScore += 2; reasons.push(`RSI low (${indicators.rsi.toFixed(1)})`); }
    else if (indicators.rsi > 70) { sellScore += 4; reasons.push(`RSI overbought (${indicators.rsi.toFixed(1)})`); }
    else if (indicators.rsi > 62) { sellScore += 2; reasons.push(`RSI high (${indicators.rsi.toFixed(1)})`); }
  }

  // 2. MACD momentum
  if (indicators.macd) {
    if (indicators.macd.histogram > 0 && indicators.macd.line > indicators.macd.signal) {
      buyScore += 2; reasons.push('MACD bullish crossover');
    }
    if (indicators.macd.histogram < 0 && indicators.macd.line < indicators.macd.signal) {
      sellScore += 2; reasons.push('MACD bearish crossover');
    }
    // Momentum strength
    if (Math.abs(indicators.macd.histogram) > atr * 0.01) {
      if (indicators.macd.histogram > 0) buyScore += 1;
      else sellScore += 1;
    }
  }

  // 3. Price vs EMAs (trend alignment)
  if (indicators.ema20 !== null) {
    if (currentPrice > indicators.ema20) { buyScore += 1; reasons.push('Price above EMA20'); }
    else { sellScore += 1; reasons.push('Price below EMA20'); }
  }

  // 4. Bollinger Band bounces (key for scalps)
  if (indicators.bollingerBands) {
    const bb = indicators.bollingerBands;
    const bbWidth = bb.upper - bb.lower;
    const pricePosition = (currentPrice - bb.lower) / bbWidth;

    if (pricePosition < 0.15) {
      buyScore += 3; reasons.push('Price at lower Bollinger Band');
    } else if (pricePosition > 0.85) {
      sellScore += 3; reasons.push('Price at upper Bollinger Band');
    }
  }

  // 5. Candlestick patterns (recent)
  const recentPatterns = patterns.filter(p => p.strength !== 'weak');
  recentPatterns.forEach(p => {
    const w = p.strength === 'strong' ? 3 : 2;
    if (p.type === 'bullish') { buyScore += w; reasons.push(`Pattern: ${p.name}`); }
    else { sellScore += w; reasons.push(`Pattern: ${p.name}`); }
  });

  // 6. Price momentum (last 3 candles)
  const momentum3 = ((currentPrice - prevPrevClose) / prevPrevClose) * 100;
  if (momentum3 > 0.05) { buyScore += 1; }
  if (momentum3 < -0.05) { sellScore += 1; }

  // 7. Support/Resistance proximity (scalp bounces)
  const nearSupport = support.some(s => Math.abs(currentPrice - s) / currentPrice < 0.002);
  const nearResistance = resistance.some(r => Math.abs(currentPrice - r) / currentPrice < 0.002);
  if (nearSupport) { buyScore += 2; reasons.push('Near support level'); }
  if (nearResistance) { sellScore += 2; reasons.push('Near resistance level'); }

  // Determine direction
  const direction = buyScore > sellScore ? 'BUY' : 'SELL';
  const strength = Math.abs(buyScore - sellScore);
  if (strength < 3) return null; // Not strong enough for a scalp

  // Calculate TA score
  const taScore = scoreTechnicals(indicators, direction);
  const patternScore = scorePatterns(patterns, direction);

  // Weighted score
  const params = getScalpParams(instrument, atr);
  const confidence = Math.round(taScore * 0.5 + patternScore * 0.3 + Math.min(strength * 10, 100) * 0.2);

  if (confidence < params.minScore) return null; // Accuracy threshold

  // Calculate tight TP/SL
  let takeProfit: number, stopLoss: number;

  if (direction === 'BUY') {
    takeProfit = Math.round((currentPrice + atr * params.tpMult) * 10000) / 10000;
    stopLoss = Math.round((currentPrice - atr * params.slMult) * 10000) / 10000;
  } else {
    takeProfit = Math.round((currentPrice - atr * params.tpMult) * 10000) / 10000;
    stopLoss = Math.round((currentPrice + atr * params.slMult) * 10000) / 10000;
  }

  const riskReward = Math.abs(takeProfit - currentPrice) / Math.abs(stopLoss - currentPrice);
  if (riskReward < 1.2) return null; // Minimum R:R for scalps

  return {
    instrument,
    direction,
    entryPrice: currentPrice,
    takeProfit,
    stopLoss,
    confidence,
    riskReward: Math.round(riskReward * 100) / 100,
    holdTime: '2-5 min',
    reasoning: reasons.slice(0, 4).join(' | '),
    taScore: Math.round(taScore),
    momentum: momentum3 > 0 ? 'bullish' : momentum3 < 0 ? 'bearish' : 'neutral',
    regime,
    timestamp: new Date().toISOString(),
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const instruments = body.instruments || ALL_INSTRUMENTS;
    const signals: ScalpSignal[] = [];

    // Scan all instruments on 1min timeframe for quick scalps
    for (const instrument of instruments) {
      try {
        // Use 1min candles for scalp trading
        const candles = await fetchCandles(instrument as Instrument, '1min', 200);
        if (candles.length < 50) continue;

        const signal = analyzeForScalp(instrument, candles);
        if (signal) {
          signals.push(signal);
        }
      } catch (e) {
        console.error(`Scalp scan error for ${instrument}:`, e);
      }
    }

    return NextResponse.json({
      success: true,
      count: signals.length,
      signals,
      scannedAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error('Scalp scan error:', e);
    return NextResponse.json({ success: false, error: 'Scalp scan failed' }, { status: 500 });
  }
}
