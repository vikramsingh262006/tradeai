import { NextRequest, NextResponse } from 'next/server';
import { fetchQuote, fetchCandles, fetchMultiQuotes } from '@/lib/price-fetcher';
import { Instrument } from '@/types';

const ALL_INSTRUMENTS: Instrument[] = ['XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD', 'US30', 'NAS100', 'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD'];

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol') as Instrument | null;
    const timeframe = searchParams.get('timeframe') || '1h';
    const type = searchParams.get('type') || 'quote';

    if (type === 'candles' && symbol) {
      const candles = await fetchCandles(symbol, timeframe);
      console.log(`Candles for ${symbol} ${timeframe}: ${candles.length} bars`);
      return NextResponse.json({ success: true, data: candles });
    }

    if (symbol) {
      const quote = await fetchQuote(symbol);
      return NextResponse.json({ success: true, data: quote });
    }

    // Fetch all quotes using batch endpoint (1 API credit instead of 6)
    const quotes = await fetchMultiQuotes(ALL_INSTRUMENTS);
    console.log(`Fetched ${quotes.length} quotes`);
    return NextResponse.json({ success: true, data: quotes });
  } catch (e: any) {
    console.error('Price API error:', e);
    return NextResponse.json({ success: false, error: e.message, data: [] }, { status: 500 });
  }
}
