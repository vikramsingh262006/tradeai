import { NextRequest, NextResponse } from 'next/server';
import { getSignals, updateSignalStatus } from '@/lib/supabase';
import { supabase } from '@/lib/supabase';
import { fetchMultiQuotes } from '@/lib/price-fetcher';
import { Instrument } from '@/types';

// Auto-check TP/SL hits and expire stale signals
async function resolveActiveSignals() {
  try {
    // 1. Get all active signals
    const { data: activeSignals, error } = await supabase
      .from('signals')
      .select('*')
      .eq('status', 'active');

    if (error || !activeSignals || activeSignals.length === 0) return;

    // 2. Get current prices for all instruments with active signals
    const instruments = [...new Set(activeSignals.map(s => s.instrument))] as Instrument[];
    let currentPrices: Record<string, number> = {};

    try {
      const quotes = await fetchMultiQuotes(instruments);
      for (const q of quotes) {
        currentPrices[q.instrument] = q.price;
      }
    } catch (e) {
      console.error('Price fetch for resolution failed:', e);
      return; // Can't resolve without prices
    }

    const now = new Date();
    const nowISO = now.toISOString();

    for (const signal of activeSignals) {
      const price = currentPrices[signal.instrument];
      if (!price) continue;

      const entry = signal.entry_price;
      const tp = signal.take_profit;
      const sl = signal.stop_loss;
      const direction = signal.direction;

      let newStatus: string | null = null;
      let points = 0;

      if (direction === 'BUY') {
        // BUY: TP is above entry, SL is below entry
        if (price >= tp) {
          newStatus = 'won';
          points = Math.round(Math.abs(tp - entry) * 100) / 100;
        } else if (price <= sl) {
          newStatus = 'lost';
          points = -Math.round(Math.abs(entry - sl) * 100) / 100;
        }
      } else {
        // SELL: TP is below entry, SL is above entry
        if (price <= tp) {
          newStatus = 'won';
          points = Math.round(Math.abs(entry - tp) * 100) / 100;
        } else if (price >= sl) {
          newStatus = 'lost';
          points = -Math.round(Math.abs(sl - entry) * 100) / 100;
        }
      }

      if (newStatus) {
        await supabase
          .from('signals')
          .update({
            status: newStatus,
            points_result: points,
            closed_at: nowISO,
          })
          .eq('id', signal.id);
        console.log(`Signal ${signal.id} (${signal.instrument} ${direction}): ${newStatus} | ${points > 0 ? '+' : ''}${points} pts`);
      }

      // Auto-expire old signals that never hit TP/SL (timeframe-based)
      const ageHours = (now.getTime() - new Date(signal.created_at).getTime()) / (1000 * 60 * 60);
      const tf = signal.timeframe || '1h';
      const maxAgeHours: Record<string, number> = {
        '1min': 0.5, '5min': 1, '15min': 2, '1h': 6, '4h': 24, '1day': 72,
      };
      const maxAge = maxAgeHours[tf] || 6;

      if (ageHours > maxAge && !newStatus) {
        // Calculate P/L at current price for expired signals
        const pnl = direction === 'BUY'
          ? Math.round((price - entry) * 100) / 100
          : Math.round((entry - price) * 100) / 100;

        await supabase
          .from('signals')
          .update({
            status: 'expired',
            points_result: pnl,
            closed_at: nowISO,
          })
          .eq('id', signal.id);
        console.log(`Signal ${signal.id} expired after ${Math.round(ageHours)}h | P/L: ${pnl > 0 ? '+' : ''}${pnl}`);
      }
    }
  } catch (e) {
    console.error('Signal resolution error:', e);
  }
}

export async function GET(request: NextRequest) {
  try {
    // Auto-resolve signals (check TP/SL + expire stale)
    await resolveActiveSignals();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || undefined;
    const instrument = searchParams.get('instrument') || undefined;
    const signals = await getSignals(status, instrument);
    return NextResponse.json({ success: true, data: signals });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, status, pointsResult } = body;
    if (!id || !status) return NextResponse.json({ success: false, error: 'Missing id or status' }, { status: 400 });
    await updateSignalStatus(id, status, pointsResult);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: 500 });
  }
}
