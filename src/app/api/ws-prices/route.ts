import { NextRequest } from 'next/server';
import { fetchMultiQuotes } from '@/lib/price-fetcher';
import { Instrument } from '@/types';

const ALL_INSTRUMENTS: Instrument[] = [
  'XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD', 'US30', 'NAS100',
  'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD',
];

// In-memory cache of latest prices (updated on each request)
let latestPrices: Record<string, { price: number; timestamp: number; change: number; changePercent: number }> = {};
let lastFetchTime = 0;
const FETCH_INTERVAL = 5000; // Minimum 5s between fetches

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const instrument = searchParams.get('symbol');

  // Refresh prices if stale
  const now = Date.now();
  if (now - lastFetchTime > FETCH_INTERVAL) {
    try {
      const quotes = await fetchMultiQuotes(ALL_INSTRUMENTS);
      for (const q of quotes) {
        latestPrices[q.instrument] = {
          price: q.price,
          timestamp: q.timestamp,
          change: q.change,
          changePercent: q.changePercent,
        };
      }
      lastFetchTime = now;
    } catch (e) {
      console.error('WS-prices fetch error:', e);
    }
  }

  if (instrument && latestPrices[instrument]) {
    return Response.json({
      success: true,
      data: { instrument, ...latestPrices[instrument] },
    });
  }

  // Return all latest prices
  const prices = Object.entries(latestPrices).map(([inst, data]) => ({
    instrument: inst,
    ...data,
  }));

  return Response.json({
    success: true,
    data: prices,
    connected: Object.keys(latestPrices).length > 0,
  });
}
