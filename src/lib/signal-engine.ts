import { Instrument, TradeSignal, Direction, TradeType, Timeframe, SignalScoring, NewsArticle } from '@/types';
import { fetchCandles, fetchDXY, fetchMultiQuotes } from './price-fetcher';
import { calculateIndicators, findSupportResistance, detectMarketRegime, detectDivergences, calculateFibonacci, getCurrentSession, scoreTechnicals } from './technical-analysis';
import { detectOrderBlocks, detectFVGs, detectLiquiditySweeps, detectCandlePatterns, scoreSMC, scorePatterns } from './smc-engine';
import { analyzeWithGroq } from './groq';
import { getRecentNews, insertSignal, getSignals } from './supabase';

const INSTRUMENTS: Instrument[] = ['XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD', 'US30', 'NAS100', 'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD'];

// ============ CORRELATION FILTER ============

function checkDXYCorrelation(instrument: Instrument, direction: Direction, dxyChange: number): { confirms: boolean; score: number } {
  // Gold & Oil = inverse to DXY, Forex pairs = inverse to DXY
  const inverseCorrelated: Instrument[] = ['XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD'];
  // Crypto has mild inverse correlation with DXY
  const cryptoPairs: Instrument[] = ['BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD'];

  if (inverseCorrelated.includes(instrument)) {
    if (direction === 'BUY' && dxyChange < 0) return { confirms: true, score: 80 };
    if (direction === 'SELL' && dxyChange > 0) return { confirms: true, score: 80 };
    if (Math.abs(dxyChange) < 0.1) return { confirms: true, score: 60 };
    return { confirms: false, score: 20 };
  }

  if (cryptoPairs.includes(instrument)) {
    // Crypto has weaker inverse DXY correlation
    if (direction === 'BUY' && dxyChange < 0) return { confirms: true, score: 70 };
    if (direction === 'SELL' && dxyChange > 0) return { confirms: true, score: 70 };
    return { confirms: true, score: 55 };
  }

  return { confirms: true, score: 60 }; // Indices — less correlated
}

// ============ CALENDAR RISK CHECK ============

async function checkCalendarRisk(): Promise<number> {
  try {
    const res = await fetch(`https://finnhub.io/api/v1/calendar/economic?token=${process.env.FINNHUB_API_KEY}`);
    if (!res.ok) return 80; // default safe
    const data = await res.json();
    const events = data.economicCalendar || data.data || data || [];
    if (!Array.isArray(events)) return 80;
    const now = Date.now();

    for (const event of events) {
      const eventTime = new Date(event.time || event.date).getTime();
      const diff = eventTime - now;
      const impact = event.impact?.toString() || '';

      if (impact === '3' || impact === 'high') {
        if (diff > 0 && diff < 30 * 60 * 1000) return 0; // Within 30 min — PAUSE
        if (diff > 0 && diff < 2 * 60 * 60 * 1000) return 50; // Within 2 hours — reduce
      }
    }
    return 90;
  } catch {
    return 80;
  }
}

// ============ RISK MANAGEMENT CHECK ============

async function checkRiskLimits(instrument: Instrument): Promise<boolean> {
  const activeSignals = await getSignals('active', instrument);
  if (activeSignals.length >= 3) return false; // Max 3 per instrument
  return true;
}

// ============ MAIN SIGNAL GENERATOR ============

export async function generateSignal(instrument: Instrument, timeframe: Timeframe = '1h'): Promise<TradeSignal | null> {
  try {
    // Check risk limits
    if (!(await checkRiskLimits(instrument))) return null;

    // 1. Fetch candle data
    const candles = await fetchCandles(instrument, timeframe, 200);
    if (candles.length < 50) return null;
    const currentPrice = candles[candles.length - 1].close;

    // 2. Calculate Technical Indicators
    const indicators = calculateIndicators(candles);
    const { support, resistance } = findSupportResistance(candles);
    const regime = detectMarketRegime(indicators, candles);
    const divergences = detectDivergences(candles);
    const fibonacci = calculateFibonacci(candles);
    const { session, quality: sessionQuality } = getCurrentSession();

    // Skip if volatile regime
    if (regime === 'volatile') return null;

    // === SESSION FILTER (skip low-quality sessions for forex) ===
    const forexPairs: Instrument[] = ['EURUSD', 'GBPUSD', 'XAUUSD', 'USOIL'];
    if (forexPairs.includes(instrument) && sessionQuality < 40) return null;

    // === ATR THRESHOLD (skip dead/flat markets) ===
    if (indicators.atr !== null && currentPrice > 0) {
      const atrPercent = (indicators.atr / currentPrice) * 100;
      if (atrPercent < 0.05) return null; // Market too flat, skip
    }

    // 3. Smart Money Concepts
    const orderBlocks = detectOrderBlocks(candles);
    const fvgs = detectFVGs(candles);
    const liquiditySweeps = detectLiquiditySweeps(candles);
    const allSMCZones = [...orderBlocks, ...fvgs, ...liquiditySweeps];
    const patterns = detectCandlePatterns(candles, { support, resistance });

    // 4. DXY Correlation
    const dxy = await fetchDXY();
    const dxyChange = dxy?.change || 0;

    // 5. Calendar Risk
    const calendarScore = await checkCalendarRisk();
    if (calendarScore === 0) return null; // High-impact news imminent

    // 6. News
    const allNews = await getRecentNews(12);
    const instrumentNews = allNews.filter(n => (n.instruments || []).includes(instrument));

    // === 6.5 MULTI-TIMEFRAME CONFLUENCE ===
    let mtfBonus = 0;
    let mtfDirection: Direction | null = null;
    try {
      const htf = timeframe === '5min' ? '1h' : timeframe === '1h' ? '4h' : '1day';
      const htfCandles = await fetchCandles(instrument, htf, 50);
      if (htfCandles.length >= 20) {
        const htfIndicators = calculateIndicators(htfCandles);
        // Check HTF trend direction
        const htfBuy = (htfIndicators.rsi !== null && htfIndicators.rsi < 45) ||
          (htfIndicators.ema20 !== null && htfIndicators.ema50 !== null && htfIndicators.ema20 > htfIndicators.ema50) ||
          (htfIndicators.macd && htfIndicators.macd.histogram > 0);
        const htfSell = (htfIndicators.rsi !== null && htfIndicators.rsi > 55) ||
          (htfIndicators.ema20 !== null && htfIndicators.ema50 !== null && htfIndicators.ema20 < htfIndicators.ema50) ||
          (htfIndicators.macd && htfIndicators.macd.histogram < 0);
        mtfDirection = htfBuy ? 'BUY' : htfSell ? 'SELL' : null;
      }
    } catch (e) { /* MTF check optional */ }

    // 7. Determine direction from TA + patterns + SMC
    let buyScore = 0, sellScore = 0;

    // TA direction
    if (indicators.rsi !== null && indicators.rsi < 35) buyScore += 2;
    if (indicators.rsi !== null && indicators.rsi > 65) sellScore += 2;
    if (indicators.macd && indicators.macd.histogram > 0) buyScore += 1;
    if (indicators.macd && indicators.macd.histogram < 0) sellScore += 1;
    if (indicators.ema20 !== null && indicators.ema50 !== null) {
      if (indicators.ema20 > indicators.ema50) buyScore += 1;
      else sellScore += 1;
    }

    // Pattern direction
    patterns.forEach(p => {
      const w = p.strength === 'strong' ? 3 : p.strength === 'moderate' ? 2 : 1;
      if (p.type === 'bullish') buyScore += w;
      else sellScore += w;
    });

    // SMC direction
    allSMCZones.forEach(z => {
      if (z.direction === 'bullish') buyScore += 2;
      else sellScore += 2;
    });

    // Divergence direction
    divergences.forEach(d => {
      if (d.type === 'bullish' || d.type === 'hidden_bullish') buyScore += 3;
      else sellScore += 3;
    });

    // News sentiment
    let bullishCount = 0, bearishCount = 0;
    instrumentNews.forEach(n => {
      if (n.sentiment === 'bullish') bullishCount++;
      else if (n.sentiment === 'bearish') bearishCount++;
    });
    buyScore += bullishCount;
    sellScore += bearishCount;

    const direction: Direction = buyScore > sellScore ? 'BUY' : 'SELL';
    const directionStrength = Math.abs(buyScore - sellScore);
    if (directionStrength < 2) return null; // Not strong enough

    // 8. DXY correlation check
    const correlation = checkDXYCorrelation(instrument, direction, dxyChange);

    // 9. Calculate scores
    const taScore = scoreTechnicals(indicators, direction);
    const smcScore = scoreSMC(allSMCZones, currentPrice, direction);
    const patternScore = scorePatterns(patterns, direction);

    // Confluence score = how many layers agree
    const mtfConfirms = mtfDirection !== null && mtfDirection === direction;
    const confluenceLayers = [
      taScore > 60,
      smcScore > 50,
      patternScore > 50,
      correlation.confirms,
      divergences.some(d => (direction === 'BUY' && (d.type === 'bullish' || d.type === 'hidden_bullish')) || (direction === 'SELL' && (d.type === 'bearish' || d.type === 'hidden_bearish'))),
      mtfConfirms, // 6th layer: Multi-Timeframe alignment
    ];
    const confluenceCount = confluenceLayers.filter(Boolean).length;
    const confluenceScore = (confluenceCount / confluenceLayers.length) * 100;
    // MTF bonus/penalty
    mtfBonus = mtfConfirms ? 15 : (mtfDirection !== null ? -10 : 0);

    const newsScore = instrumentNews.length > 0
      ? ((direction === 'BUY' ? bullishCount : bearishCount) / Math.max(1, instrumentNews.length)) * 100
      : 50;

    const scoring: SignalScoring = {
      taScore: Math.round(taScore),
      smcScore: Math.round(smcScore),
      patternScore: Math.round(patternScore),
      confluenceScore: Math.round(confluenceScore),
      newsScore: Math.round(newsScore),
      correlationScore: correlation.score,
      calendarScore,
      finalScore: 0,
    };

    // 7-layer weighted score + MTF bonus
    scoring.finalScore = Math.min(100, Math.max(0, Math.round(
      scoring.taScore * 0.20 +
      scoring.smcScore * 0.20 +
      scoring.patternScore * 0.15 +
      scoring.confluenceScore * 0.15 +
      scoring.newsScore * 0.10 +
      scoring.correlationScore * 0.10 +
      scoring.calendarScore * 0.10 +
      mtfBonus // MTF alignment bonus (+15) or penalty (-10)
    )));

    // Threshold check
    if (scoring.finalScore < 65) return null;

    // 10. Groq AI for reasoning + refined levels
    const groqResult = await analyzeWithGroq({
      instrument, currentPrice, indicators, patterns, smcZones: allSMCZones,
      divergences, news: instrumentNews, marketRegime: regime, supportLevels: support, resistanceLevels: resistance,
    });

    // 11. ATR-based TP/SL
    const atr = indicators.atr || (currentPrice * 0.005);
    let entryPrice = currentPrice;
    let takeProfit: number, stopLoss: number;

    if (direction === 'BUY') {
      stopLoss = Math.round((entryPrice - atr * 1.5) * 100) / 100;
      takeProfit = Math.round((entryPrice + atr * 2.5) * 100) / 100;
    } else {
      stopLoss = Math.round((entryPrice + atr * 1.5) * 100) / 100;
      takeProfit = Math.round((entryPrice - atr * 2.5) * 100) / 100;
    }

    // Use Groq levels if available and reasonable
    if (groqResult && groqResult.takeProfit && groqResult.stopLoss) {
      const groqTP = groqResult.takeProfit;
      const groqSL = groqResult.stopLoss;

      // Validate: BUY → TP > entry > SL; SELL → SL > entry > TP
      if (direction === 'BUY' && groqTP > entryPrice && groqSL < entryPrice) {
        takeProfit = groqTP;
        stopLoss = groqSL;
      } else if (direction === 'SELL' && groqTP < entryPrice && groqSL > entryPrice) {
        takeProfit = groqTP;
        stopLoss = groqSL;
      } else if (direction === 'SELL' && groqTP > entryPrice && groqSL < entryPrice) {
        // Groq returned inverted levels — swap them
        takeProfit = groqSL;
        stopLoss = groqTP;
      } else if (direction === 'BUY' && groqTP < entryPrice && groqSL > entryPrice) {
        // Groq returned inverted levels — swap them
        takeProfit = groqSL;
        stopLoss = groqTP;
      }
      // else: keep ATR-based levels (Groq levels too far off)
    }

    const riskReward = Math.abs(takeProfit - entryPrice) / Math.abs(stopLoss - entryPrice);
    if (riskReward < 1.5) return null; // Minimum R:R

    // Determine trade type
    const tradeType: TradeType = ['1min', '5min', '15min'].includes(timeframe) ? 'SCALP' : 'SWING';

    // Calculate historical win rate for this instrument
    const allSignals = await getSignals(undefined, instrument);
    const closed = allSignals.filter(s => s.status === 'won' || s.status === 'lost');
    const won = allSignals.filter(s => s.status === 'won');
    const winRate = closed.length > 0 ? (won.length / closed.length) * 100 : 65;

    const signal: TradeSignal = {
      instrument, direction, tradeType, timeframe,
      entryPrice, takeProfit, stopLoss,
      confidence: scoring.finalScore,
      winRate: Math.round(winRate * 10) / 10,
      riskReward: Math.round(riskReward * 100) / 100,
      pointsTarget: Math.round(Math.abs(takeProfit - entryPrice) * 100) / 100,
      scoring,
      reasoning: groqResult?.reasoning || `${direction} signal based on ${confluenceCount}/5 confluence layers. ${patterns.map(p => p.name).join(', ') || 'No patterns'}. Market: ${regime}`,
      indicatorsUsed: ['RSI', 'MACD', 'BB', 'EMA', 'ADX', 'ATR'].filter((_, i) => [indicators.rsi, indicators.macd, indicators.bollingerBands, indicators.ema20, indicators.adx, indicators.atr][i] !== null),
      patternsFound: patterns.map(p => p.name),
      smcZones: allSMCZones.map(z => `${z.zoneType}:${z.direction}`),
      divergences: divergences.map(d => `${d.type}:${d.indicator}`),
      fibLevels: fibonacci ? [fibonacci.level_382, fibonacci.level_500, fibonacci.level_618] : [],
      marketRegime: regime,
      session: session as any,
      newsIds: instrumentNews.slice(0, 5).map(n => n.id).filter(Boolean) as string[],
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    // Prevent duplicate signals: skip if same instrument+direction is already active within 30min
    const recentDuplicates = allSignals.filter(s =>
      s.status === 'active' &&
      s.direction === direction &&
      s.created_at &&
      (Date.now() - new Date(s.created_at).getTime()) < 30 * 60 * 1000
    );
    if (recentDuplicates.length > 0) {
      console.log(`Skipping duplicate ${direction} ${instrument} — ${recentDuplicates.length} active signal(s) already exist`);
      return null;
    }

    // Save to DB
    await insertSignal(signal);

    return signal;
  } catch (e) {
    console.error(`Signal generation error for ${instrument}:`, e);
    return null;
  }
}

// ============ SCAN ALL INSTRUMENTS ============

export async function scanAllInstruments(): Promise<TradeSignal[]> {
  const signals: TradeSignal[] = [];

  // Process instruments in parallel batches of 4 for speed
  const batchSize = 4;
  for (let i = 0; i < INSTRUMENTS.length; i += batchSize) {
    const batch = INSTRUMENTS.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(async (instrument) => {
        try {
          // Use 1h as primary timeframe for faster scanning
          const signal = await generateSignal(instrument, '1h');
          return signal;
        } catch (e) {
          console.error(`Scan error for ${instrument}:`, e);
          return null;
        }
      })
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        signals.push(r.value);
      }
    }
  }

  return signals;
}
