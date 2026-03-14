import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

// This endpoint verifies the chart_patterns table exists
// If it doesn't, returns the SQL to create it manually
export async function POST() {
  try {
    // Try a simple query to verify table exists
    const { error: queryError } = await supabase.from('chart_patterns').select('id').limit(1);
    if (queryError) {
      return NextResponse.json({
        success: false,
        error: 'Table does not exist. Please create it manually in Supabase SQL editor.',
        sql: `CREATE TABLE IF NOT EXISTS chart_patterns (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  instrument text NOT NULL,
  timeframe text NOT NULL,
  pattern_name text NOT NULL,
  pattern_type text NOT NULL,
  strength text NOT NULL DEFAULT 'moderate',
  price_at_detection double precision,
  near_sr boolean DEFAULT false,
  detected_at timestamptz DEFAULT now(),
  UNIQUE(instrument, timeframe, pattern_name)
);
ALTER TABLE chart_patterns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all" ON chart_patterns FOR ALL USING (true);
CREATE INDEX IF NOT EXISTS idx_patterns_instrument ON chart_patterns(instrument);
CREATE INDEX IF NOT EXISTS idx_patterns_detected_at ON chart_patterns(detected_at);`
      });
    }

    return NextResponse.json({ success: true, message: 'chart_patterns table ready' });
  } catch (e) {
    return NextResponse.json({ success: false, error: String(e) }, { status: 500 });
  }
}
