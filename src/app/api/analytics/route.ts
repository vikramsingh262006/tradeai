import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function GET() {
  try {
    // Fetch all signals for analytics
    const { data: signals = [] } = await supabase.from('signals')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);

    const all = signals || [];
    const closed = all.filter((s: any) => s.status === 'won' || s.status === 'lost');
    const won = all.filter((s: any) => s.status === 'won');
    const lost = all.filter((s: any) => s.status === 'lost');
    const active = all.filter((s: any) => s.status === 'active');

    // Win rate by instrument
    const instrumentStats: Record<string, { total: number; won: number; lost: number; points: number }> = {};
    for (const s of closed) {
      if (!instrumentStats[s.instrument]) instrumentStats[s.instrument] = { total: 0, won: 0, lost: 0, points: 0 };
      instrumentStats[s.instrument].total++;
      if (s.status === 'won') instrumentStats[s.instrument].won++;
      else instrumentStats[s.instrument].lost++;
      instrumentStats[s.instrument].points += s.points_result || 0;
    }

    // Win rate by timeframe
    const timeframeStats: Record<string, { total: number; won: number }> = {};
    for (const s of closed) {
      const tf = s.timeframe || '1h';
      if (!timeframeStats[tf]) timeframeStats[tf] = { total: 0, won: 0 };
      timeframeStats[tf].total++;
      if (s.status === 'won') timeframeStats[tf].won++;
    }

    // Win rate by direction
    const directionStats = {
      BUY: { total: 0, won: 0 },
      SELL: { total: 0, won: 0 },
    };
    for (const s of closed) {
      const d = s.direction as 'BUY' | 'SELL';
      if (directionStats[d]) {
        directionStats[d].total++;
        if (s.status === 'won') directionStats[d].won++;
      }
    }

    // Equity curve (cumulative P/L over time)
    const equityCurve: { date: string; cumPL: number; trades: number }[] = [];
    let cumPL = 0;
    const sortedClosed = [...closed].sort((a: any, b: any) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    for (const s of sortedClosed) {
      cumPL += s.points_result || 0;
      equityCurve.push({
        date: s.created_at?.split('T')[0] || '',
        cumPL: Math.round(cumPL * 100) / 100,
        trades: equityCurve.length + 1,
      });
    }

    // Monthly performance
    const monthlyPerf: Record<string, { won: number; lost: number; points: number }> = {};
    for (const s of closed) {
      const month = s.created_at?.slice(0, 7) || 'unknown';
      if (!monthlyPerf[month]) monthlyPerf[month] = { won: 0, lost: 0, points: 0 };
      if (s.status === 'won') monthlyPerf[month].won++;
      else monthlyPerf[month].lost++;
      monthlyPerf[month].points += s.points_result || 0;
    }

    // Daily heat data
    const dailyHeat: Record<string, { won: number; lost: number }> = {};
    for (const s of closed) {
      const day = s.created_at?.split('T')[0] || '';
      if (!dailyHeat[day]) dailyHeat[day] = { won: 0, lost: 0 };
      if (s.status === 'won') dailyHeat[day].won++;
      else dailyHeat[day].lost++;
    }

    // Calculate advanced metrics
    const allPL = sortedClosed.map((s: any) => s.points_result || 0);
    let maxDrawdown = 0, peak = 0, runCumPL = 0;
    for (const pl of allPL) {
      runCumPL += pl;
      if (runCumPL > peak) peak = runCumPL;
      const dd = peak - runCumPL;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }

    const avgWin = won.length > 0 ? won.reduce((s: number, x: any) => s + (x.points_result || 0), 0) / won.length : 0;
    const avgLoss = lost.length > 0 ? Math.abs(lost.reduce((s: number, x: any) => s + (x.points_result || 0), 0) / lost.length) : 0;
    const profitFactor = avgLoss > 0 ? (avgWin * won.length) / (avgLoss * lost.length) : avgWin > 0 ? 999 : 0;

    // Best/worst instrument
    const bestInstrument = Object.entries(instrumentStats)
      .sort((a, b) => (b[1].won / Math.max(1, b[1].total)) - (a[1].won / Math.max(1, a[1].total)))[0];
    const worstInstrument = Object.entries(instrumentStats)
      .sort((a, b) => (a[1].won / Math.max(1, a[1].total)) - (b[1].won / Math.max(1, b[1].total)))[0];

    return NextResponse.json({
      success: true,
      data: {
        overview: {
          totalSignals: all.length,
          activeSignals: active.length,
          closedSignals: closed.length,
          winRate: closed.length > 0 ? Math.round((won.length / closed.length) * 1000) / 10 : 0,
          totalPoints: Math.round(cumPL * 100) / 100,
          maxDrawdown: Math.round(maxDrawdown * 100) / 100,
          avgWin: Math.round(avgWin * 100) / 100,
          avgLoss: Math.round(avgLoss * 100) / 100,
          profitFactor: Math.round(profitFactor * 100) / 100,
          bestInstrument: bestInstrument ? { name: bestInstrument[0], winRate: Math.round((bestInstrument[1].won / bestInstrument[1].total) * 100) } : null,
          worstInstrument: worstInstrument ? { name: worstInstrument[0], winRate: Math.round((worstInstrument[1].won / worstInstrument[1].total) * 100) } : null,
        },
        instrumentStats,
        timeframeStats,
        directionStats,
        equityCurve,
        monthlyPerf,
        dailyHeat,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: 500 });
  }
}
