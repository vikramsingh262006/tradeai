import { NextRequest, NextResponse } from 'next/server';
import { generateSignal, scanAllInstruments } from '@/lib/signal-engine';
import { Instrument, Timeframe } from '@/types';

export const maxDuration = 60; // Allow up to 60 seconds

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { instrument, timeframe, scanAll } = body;

    if (scanAll) {
      console.log('Starting full market scan...');
      const signals = await scanAllInstruments();
      console.log(`Scan complete: ${signals.length} signals found`);
      return NextResponse.json({ success: true, data: signals, count: signals.length });
    }

    if (!instrument) {
      return NextResponse.json({ success: false, error: 'Missing instrument' }, { status: 400 });
    }

    const signal = await generateSignal(instrument as Instrument, (timeframe || '1h') as Timeframe);
    return NextResponse.json({ success: true, data: signal });
  } catch (e: any) {
    console.error('Analyze error:', e);
    return NextResponse.json({ success: false, error: e.message }, { status: 500 });
  }
}
