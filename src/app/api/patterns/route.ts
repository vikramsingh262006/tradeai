import { NextRequest, NextResponse } from 'next/server';
import { fetchCandles } from '@/lib/price-fetcher';
import { calculateIndicators, findSupportResistance } from '@/lib/technical-analysis';
import { detectCandlePatterns, detectOrderBlocks, detectFVGs, detectLiquiditySweeps } from '@/lib/smc-engine';
import { insertPatterns, getRecentPatterns, getPatternStats } from '@/lib/supabase';
import { Instrument } from '@/types';

const ALL_INSTRUMENTS: Instrument[] = [
  'XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD', 'US30', 'NAS100',
  'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD',
];

const TIMEFRAMES = ['1h', '4h'];

// GET: Retrieve detected patterns
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const instrument = searchParams.get('instrument') || undefined;
  const statsOnly = searchParams.get('stats') === 'true';

  try {
    if (statsOnly) {
      const stats = await getPatternStats();
      return NextResponse.json({ success: true, data: stats });
    }
    const patterns = await getRecentPatterns(instrument, 100);
    return NextResponse.json({ success: true, data: patterns });
  } catch (e) {
    console.error('Pattern fetch error:', e);
    return NextResponse.json({ success: false, error: 'Failed to fetch patterns' }, { status: 500 });
  }
}

// POST: Scan and detect patterns across all instruments
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const instruments = body.instruments || ALL_INSTRUMENTS;
    const allDetected: any[] = [];

    for (const instrument of instruments) {
      for (const timeframe of TIMEFRAMES) {
        try {
          const candles = await fetchCandles(instrument as Instrument, timeframe, 200);
          if (candles.length < 20) continue;

          const { support, resistance } = findSupportResistance(candles);

          // Detect candlestick patterns
          const candlePatterns = detectCandlePatterns(candles, { support, resistance });

          // Detect SMC zones
          const orderBlocks = detectOrderBlocks(candles);
          const fvgs = detectFVGs(candles);
          const sweeps = detectLiquiditySweeps(candles);

          // Add instrument/timeframe to each pattern
          const withMeta = candlePatterns.map(p => ({
            ...p,
            instrument,
            timeframe,
          }));

          // Add SMC zones as patterns too
          for (const ob of orderBlocks) {
            withMeta.push({
              name: `Order Block (${ob.direction})`,
              type: ob.direction === 'bullish' ? 'bullish' : 'bearish',
              strength: 'strong' as const,
              priceAtDetection: (ob.priceHigh + ob.priceLow) / 2,
              nearSR: true,
              instrument,
              timeframe,
            });
          }
          for (const fvg of fvgs) {
            withMeta.push({
              name: `FVG (${fvg.direction})`,
              type: fvg.direction === 'bullish' ? 'bullish' : 'bearish',
              strength: 'moderate' as const,
              priceAtDetection: (fvg.priceHigh + fvg.priceLow) / 2,
              nearSR: false,
              instrument,
              timeframe,
            });
          }
          for (const sw of sweeps) {
            withMeta.push({
              name: `Liquidity Sweep (${sw.direction})`,
              type: sw.direction === 'bullish' ? 'bullish' : 'bearish',
              strength: 'strong' as const,
              priceAtDetection: (sw.priceHigh + sw.priceLow) / 2,
              nearSR: true,
              instrument,
              timeframe,
            });
          }

          allDetected.push(...withMeta);
        } catch (e) {
          console.error(`Pattern scan error for ${instrument} ${timeframe}:`, e);
        }
      }
    }

    // Save to database
    let saved = 0;
    try {
      const result = await insertPatterns(allDetected);
      saved = result.length;
    } catch (e) {
      console.error('Pattern save error:', e);
    }

    return NextResponse.json({
      success: true,
      detected: allDetected.length,
      saved,
      patterns: allDetected,
      scannedAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error('Pattern scan error:', e);
    return NextResponse.json({ success: false, error: 'Pattern scan failed' }, { status: 500 });
  }
}
