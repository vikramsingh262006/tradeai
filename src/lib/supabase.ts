import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// ============ NEWS ============
export async function insertNews(articles: any[]) {
  if (!articles || articles.length === 0) return [];
  
  // Insert one by one to handle duplicates gracefully
  const results = [];
  for (const a of articles) {
    try {
      const { data, error } = await supabase.from('news').upsert({
        title: a.title,
        summary: a.summary || '',
        source: a.source,
        url: a.url || '',
        sentiment: a.sentiment,
        sentiment_score: a.sentimentScore || 0,
        relevance_score: a.relevanceScore || 0,
        instruments: a.instruments || [],
        published_at: a.publishedAt || new Date().toISOString(),
      }, { 
        onConflict: 'title',
        ignoreDuplicates: false 
      }).select();
      if (data) results.push(...data);
      if (error) console.error('Insert single news error:', error.message);
    } catch (e) {
      console.error('News insert exception:', e);
    }
  }
  console.log(`Inserted/updated ${results.length}/${articles.length} news articles`);
  return results;
}

export async function getRecentNews(hours = 48) {
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('news')
    .select('*')
    .gte('fetched_at', cutoff)
    .order('fetched_at', { ascending: false })
    .limit(50);
  if (error) console.error('Get news error:', error);
  return data || [];
}

// ============ SIGNALS ============
export async function insertSignal(signal: any) {
  const { data, error } = await supabase.from('signals').insert({
    instrument: signal.instrument,
    direction: signal.direction,
    trade_type: signal.tradeType,
    timeframe: signal.timeframe,
    entry_price: signal.entryPrice,
    take_profit: signal.takeProfit,
    stop_loss: signal.stopLoss,
    confidence: signal.confidence,
    win_rate: signal.winRate,
    risk_reward: signal.riskReward,
    points_target: signal.pointsTarget,
    ta_score: signal.scoring?.taScore,
    smc_score: signal.scoring?.smcScore,
    pattern_score: signal.scoring?.patternScore,
    confluence_score: signal.scoring?.confluenceScore,
    news_score: signal.scoring?.newsScore,
    correlation_score: signal.scoring?.correlationScore,
    calendar_score: signal.scoring?.calendarScore,
    final_score: signal.scoring?.finalScore,
    reasoning: signal.reasoning,
    indicators_used: signal.indicatorsUsed,
    patterns_found: signal.patternsFound,
    smc_zones: signal.smcZones,
    divergences: signal.divergences,
    fib_levels: signal.fibLevels,
    market_regime: signal.marketRegime,
    session: signal.session,
    backtest_win_count: signal.backtestWinCount,
    backtest_total: signal.backtestTotal,
    news_ids: signal.newsIds,
    status: 'active',
  }).select().single();
  if (error) console.error('Insert signal error:', error);
  return data;
}

export async function getSignals(status?: string, instrument?: string) {
  let query = supabase.from('signals').select('*').order('created_at', { ascending: false });
  if (status) query = query.eq('status', status);
  if (instrument) query = query.eq('instrument', instrument);
  const { data, error } = await query.limit(100);
  if (error) console.error('Get signals error:', error);
  return data || [];
}

export async function updateSignalStatus(id: string, status: string, pointsResult?: number) {
  const update: any = { status, closed_at: new Date().toISOString() };
  if (pointsResult !== undefined) update.points_result = pointsResult;
  const { error } = await supabase.from('signals').update(update).eq('id', id);
  if (error) console.error('Update signal error:', error);
}

// ============ PRICE HISTORY ============
export async function insertPriceHistory(records: any[]) {
  const { error } = await supabase.from('price_history').insert(
    records.map(r => ({
      instrument: r.instrument,
      timeframe: r.timeframe,
      open: r.open, high: r.high, low: r.low, close: r.close,
      volume: r.volume,
      recorded_at: r.timestamp ? new Date(r.timestamp * 1000).toISOString() : new Date().toISOString(),
    }))
  );
  if (error) console.error('Insert price error:', error);
}

export async function getPriceHistory(instrument: string, timeframe: string, limit = 200) {
  const { data, error } = await supabase
    .from('price_history')
    .select('*')
    .eq('instrument', instrument)
    .eq('timeframe', timeframe)
    .order('recorded_at', { ascending: false })
    .limit(limit);
  if (error) console.error('Get price history error:', error);
  return (data || []).reverse();
}

// ============ SMC ZONES ============
export async function insertSMCZone(zone: any) {
  const { error } = await supabase.from('smc_zones').insert({
    instrument: zone.instrument,
    timeframe: zone.timeframe,
    zone_type: zone.zoneType,
    direction: zone.direction,
    price_high: zone.priceHigh,
    price_low: zone.priceLow,
  });
  if (error) console.error('Insert SMC zone error:', error);
}

export async function getActiveSMCZones(instrument: string, timeframe: string) {
  const { data, error } = await supabase
    .from('smc_zones')
    .select('*')
    .eq('instrument', instrument)
    .eq('timeframe', timeframe)
    .eq('is_mitigated', false)
    .order('detected_at', { ascending: false })
    .limit(20);
  if (error) console.error('Get SMC zones error:', error);
  return data || [];
}

// ============ ECONOMIC EVENTS ============
export async function insertEconomicEvents(events: any[]) {
  const { error } = await supabase.from('economic_events').insert(
    events.map(e => ({
      title: e.title,
      country: e.country,
      impact: e.impact,
      forecast: e.forecast,
      previous: e.previous,
      actual: e.actual,
      event_time: e.eventTime,
    }))
  );
  if (error) console.error('Insert events error:', error);
}

export async function getUpcomingEvents(hours = 24) {
  const now = new Date().toISOString();
  const until = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('economic_events')
    .select('*')
    .gte('event_time', now)
    .lte('event_time', until)
    .order('event_time', { ascending: true });
  if (error) console.error('Get events error:', error);
  return data || [];
}

// ============ PERFORMANCE ============
export async function getPerformanceLog(days = 30) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const { data, error } = await supabase
    .from('performance_log')
    .select('*')
    .gte('date', since)
    .order('date', { ascending: true });
  if (error) console.error('Get performance error:', error);
  return data || [];
}

export async function getDashboardStats() {
  const signals = await getSignals();
  const active = signals.filter(s => s.status === 'active');
  const won = signals.filter(s => s.status === 'won');
  const lost = signals.filter(s => s.status === 'lost');
  const closed = [...won, ...lost];
  const winRate = closed.length > 0 ? (won.length / closed.length) * 100 : 0;
  const totalPoints = closed.reduce((sum, s) => sum + (s.points_result || 0), 0);

  const today = new Date().toISOString().split('T')[0];
  const todaySignals = signals.filter(s => s.created_at?.startsWith(today));
  const todayClosed = todaySignals.filter(s => s.status === 'won' || s.status === 'lost');
  const todayWon = todaySignals.filter(s => s.status === 'won');

  const instrumentCounts: Record<string, number> = {};
  won.forEach(s => { instrumentCounts[s.instrument] = (instrumentCounts[s.instrument] || 0) + 1; });
  const bestInstrument = Object.entries(instrumentCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'N/A';

  return {
    totalSignals: signals.length,
    activeSignals: active.length,
    winRate: Math.round(winRate * 10) / 10,
    totalPoints: Math.round(totalPoints * 10) / 10,
    bestInstrument,
    todaySignals: todaySignals.length,
    todayWinRate: todayClosed.length > 0 ? Math.round((todayWon.length / todayClosed.length) * 1000) / 10 : 0,
  };
}

// ============ CHART PATTERNS ============

export async function insertPatterns(patterns: any[]) {
  if (!patterns || patterns.length === 0) return [];
  const results = [];
  for (const p of patterns) {
    try {
      const { data, error } = await supabase.from('chart_patterns').upsert({
        instrument: p.instrument,
        timeframe: p.timeframe,
        pattern_name: p.name,
        pattern_type: p.type,
        strength: p.strength,
        price_at_detection: p.priceAtDetection,
        near_sr: p.nearSR,
        detected_at: new Date().toISOString(),
      }, {
        onConflict: 'instrument,timeframe,pattern_name',
        ignoreDuplicates: false,
      }).select();
      if (data) results.push(...data);
    } catch (e) { /* ignore duplicates */ }
  }
  return results;
}

export async function getRecentPatterns(instrument?: string, limit = 50): Promise<any[]> {
  let query = supabase.from('chart_patterns')
    .select('*')
    .order('detected_at', { ascending: false })
    .limit(limit);
  if (instrument) query = query.eq('instrument', instrument);
  const { data } = await query;
  return data || [];
}

export async function getPatternStats(): Promise<any[]> {
  const { data } = await supabase.from('chart_patterns')
    .select('pattern_name, pattern_type, strength, instrument')
    .order('detected_at', { ascending: false })
    .limit(500);
  if (!data) return [];

  // Aggregate pattern frequency
  const stats: Record<string, { count: number; type: string; strength: string; instruments: Set<string> }> = {};
  for (const p of data) {
    if (!stats[p.pattern_name]) {
      stats[p.pattern_name] = { count: 0, type: p.pattern_type, strength: p.strength, instruments: new Set() };
    }
    stats[p.pattern_name].count++;
    stats[p.pattern_name].instruments.add(p.instrument);
  }
  return Object.entries(stats).map(([name, s]) => ({
    name, ...s, instruments: Array.from(s.instruments),
  })).sort((a, b) => b.count - a.count);
}
