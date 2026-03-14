import { OHLCV, SMCZone, CandlePattern, PatternStrength } from '@/types';

// ============ ORDER BLOCK DETECTION ============

export function detectOrderBlocks(candles: OHLCV[], lookback = 30): SMCZone[] {
  const zones: SMCZone[] = [];
  if (candles.length < lookback) return zones;
  const recent = candles.slice(-lookback);

  for (let i = 1; i < recent.length - 2; i++) {
    const prev = recent[i - 1];
    const curr = recent[i];
    const next1 = recent[i + 1];
    const next2 = recent[i + 2];

    // Bullish Order Block: bearish candle followed by strong bullish move
    if (curr.close < curr.open) {
      const moveUp = next1.close - curr.close;
      const avgRange = (candles.slice(-20).reduce((s, c) => s + (c.high - c.low), 0)) / 20;
      if (moveUp > avgRange * 1.5 && next2.close > next1.close) {
        zones.push({
          instrument: '', timeframe: '',
          zoneType: 'order_block', direction: 'bullish',
          priceHigh: curr.high, priceLow: curr.low,
          isMitigated: false,
        });
      }
    }

    // Bearish Order Block: bullish candle followed by strong bearish move
    if (curr.close > curr.open) {
      const moveDown = curr.close - next1.close;
      const avgRange = (candles.slice(-20).reduce((s, c) => s + (c.high - c.low), 0)) / 20;
      if (moveDown > avgRange * 1.5 && next2.close < next1.close) {
        zones.push({
          instrument: '', timeframe: '',
          zoneType: 'order_block', direction: 'bearish',
          priceHigh: curr.high, priceLow: curr.low,
          isMitigated: false,
        });
      }
    }
  }
  return zones.slice(-5);
}

// ============ FAIR VALUE GAP DETECTION ============

export function detectFVGs(candles: OHLCV[], lookback = 30): SMCZone[] {
  const zones: SMCZone[] = [];
  if (candles.length < lookback) return zones;
  const recent = candles.slice(-lookback);

  for (let i = 1; i < recent.length - 1; i++) {
    const c1 = recent[i - 1];
    const c2 = recent[i];
    const c3 = recent[i + 1];

    // Bullish FVG: gap between c1.high and c3.low (c2 is impulse up)
    if (c3.low > c1.high && c2.close > c2.open) {
      zones.push({
        instrument: '', timeframe: '',
        zoneType: 'fvg', direction: 'bullish',
        priceHigh: c3.low, priceLow: c1.high,
        isMitigated: false,
      });
    }

    // Bearish FVG: gap between c3.high and c1.low (c2 is impulse down)
    if (c3.high < c1.low && c2.close < c2.open) {
      zones.push({
        instrument: '', timeframe: '',
        zoneType: 'fvg', direction: 'bearish',
        priceHigh: c1.low, priceLow: c3.high,
        isMitigated: false,
      });
    }
  }
  return zones.slice(-5);
}

// ============ LIQUIDITY SWEEP DETECTION ============

export function detectLiquiditySweeps(candles: OHLCV[], lookback = 30): SMCZone[] {
  const zones: SMCZone[] = [];
  if (candles.length < lookback + 5) return zones;
  const recent = candles.slice(-lookback);

  for (let i = 5; i < recent.length - 1; i++) {
    const curr = recent[i];
    const prev5High = Math.max(...recent.slice(i - 5, i).map(c => c.high));
    const prev5Low = Math.min(...recent.slice(i - 5, i).map(c => c.low));

    // Bullish sweep: wick below previous lows then close above
    if (curr.low < prev5Low && curr.close > prev5Low && curr.close > curr.open) {
      zones.push({
        instrument: '', timeframe: '',
        zoneType: 'liquidity', direction: 'bullish',
        priceHigh: prev5Low, priceLow: curr.low,
        isMitigated: false,
      });
    }

    // Bearish sweep: wick above previous highs then close below
    if (curr.high > prev5High && curr.close < prev5High && curr.close < curr.open) {
      zones.push({
        instrument: '', timeframe: '',
        zoneType: 'liquidity', direction: 'bearish',
        priceHigh: curr.high, priceLow: prev5High,
        isMitigated: false,
      });
    }
  }
  return zones.slice(-3);
}

export function detectCandlePatterns(candles: OHLCV[], srLevels: { support: number[]; resistance: number[] }): CandlePattern[] {
  const patterns: CandlePattern[] = [];
  if (candles.length < 10) return patterns;

  const last5 = candles.slice(-6);
  const [, , prev2, prev, curr] = [last5[0], last5[1], last5[2], last5[3], last5[4]];
  const body = Math.abs(curr.close - curr.open);
  const range = curr.high - curr.low;
  const upperWick = curr.high - Math.max(curr.close, curr.open);
  const lowerWick = Math.min(curr.close, curr.open) - curr.low;
  const isBullish = curr.close > curr.open;
  const price = curr.close;

  const prevBody = Math.abs(prev.close - prev.open);
  const prevRange = prev.high - prev.low;
  const prevBullish = prev.close > prev.open;

  const nearSupport = srLevels.support.some(s => Math.abs(price - s) / price < 0.005);
  const nearResistance = srLevels.resistance.some(r => Math.abs(price - r) / price < 0.005);
  const nearSR = nearSupport || nearResistance;
  const str = (s: PatternStrength): PatternStrength => nearSR ? 'strong' : s;

  // ====== SINGLE CANDLE PATTERNS ======

  // 1. Hammer (bullish reversal at support)
  if (lowerWick > body * 2 && upperWick < body * 0.5 && body > 0 && nearSupport) {
    patterns.push({ name: 'Hammer', type: 'bullish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 2. Inverted Hammer (bullish reversal)
  if (upperWick > body * 2 && lowerWick < body * 0.5 && body > 0 && nearSupport) {
    patterns.push({ name: 'Inverted Hammer', type: 'bullish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 3. Shooting Star (bearish reversal at resistance)
  if (upperWick > body * 2 && lowerWick < body * 0.5 && body > 0 && nearResistance) {
    patterns.push({ name: 'Shooting Star', type: 'bearish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 4. Hanging Man (bearish reversal after uptrend)
  if (lowerWick > body * 2 && upperWick < body * 0.5 && body > 0 && nearResistance) {
    patterns.push({ name: 'Hanging Man', type: 'bearish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 5. Doji (indecision)
  if (body < range * 0.1 && range > 0) {
    // Dragonfly Doji (long lower wick)
    if (lowerWick > range * 0.6) {
      patterns.push({ name: 'Dragonfly Doji', type: 'bullish', strength: str('moderate'), priceAtDetection: price, nearSR });
    }
    // Gravestone Doji (long upper wick)
    else if (upperWick > range * 0.6) {
      patterns.push({ name: 'Gravestone Doji', type: 'bearish', strength: str('moderate'), priceAtDetection: price, nearSR });
    }
    // Regular Doji
    else {
      patterns.push({ name: 'Doji', type: isBullish ? 'bullish' : 'bearish', strength: str('weak'), priceAtDetection: price, nearSR });
    }
  }

  // 6. Marubozu (full body, no wicks = strong momentum)
  if (range > 0 && body > range * 0.85) {
    if (isBullish) {
      patterns.push({ name: 'Bullish Marubozu', type: 'bullish', strength: 'strong', priceAtDetection: price, nearSR });
    } else {
      patterns.push({ name: 'Bearish Marubozu', type: 'bearish', strength: 'strong', priceAtDetection: price, nearSR });
    }
  }

  // 7. Spinning Top (small body, long wicks = indecision)
  if (body < range * 0.25 && upperWick > body * 1.5 && lowerWick > body * 1.5 && body > 0) {
    patterns.push({ name: 'Spinning Top', type: isBullish ? 'bullish' : 'bearish', strength: 'weak', priceAtDetection: price, nearSR });
  }

  // ====== TWO CANDLE PATTERNS ======

  // 8. Bullish Engulfing
  if (!prevBullish && isBullish && curr.close > prev.open && curr.open < prev.close) {
    patterns.push({ name: 'Bullish Engulfing', type: 'bullish', strength: str('strong'), priceAtDetection: price, nearSR });
  }

  // 9. Bearish Engulfing
  if (prevBullish && !isBullish && curr.close < prev.open && curr.open > prev.close) {
    patterns.push({ name: 'Bearish Engulfing', type: 'bearish', strength: str('strong'), priceAtDetection: price, nearSR });
  }

  // 10. Bullish Harami (small bullish inside big bearish)
  if (!prevBullish && isBullish && body < prevBody * 0.5 && curr.high < prev.open && curr.low > prev.close) {
    patterns.push({ name: 'Bullish Harami', type: 'bullish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 11. Bearish Harami (small bearish inside big bullish)
  if (prevBullish && !isBullish && body < prevBody * 0.5 && curr.high < prev.close && curr.low > prev.open) {
    patterns.push({ name: 'Bearish Harami', type: 'bearish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 12. Piercing Line (bullish reversal)
  if (!prevBullish && isBullish && curr.open < prev.low && curr.close > (prev.open + prev.close) / 2 && curr.close < prev.open) {
    patterns.push({ name: 'Piercing Line', type: 'bullish', strength: str('strong'), priceAtDetection: price, nearSR });
  }

  // 13. Dark Cloud Cover (bearish reversal)
  if (prevBullish && !isBullish && curr.open > prev.high && curr.close < (prev.open + prev.close) / 2 && curr.close > prev.open) {
    patterns.push({ name: 'Dark Cloud Cover', type: 'bearish', strength: str('strong'), priceAtDetection: price, nearSR });
  }

  // 14. Tweezer Bottom (bullish)
  if (Math.abs(prev.low - curr.low) / price < 0.001 && !prevBullish && isBullish) {
    patterns.push({ name: 'Tweezer Bottom', type: 'bullish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // 15. Tweezer Top (bearish)
  if (Math.abs(prev.high - curr.high) / price < 0.001 && prevBullish && !isBullish) {
    patterns.push({ name: 'Tweezer Top', type: 'bearish', strength: str('moderate'), priceAtDetection: price, nearSR });
  }

  // ====== THREE CANDLE PATTERNS ======

  // 16. Morning Star (bullish reversal)
  const prev2Body = Math.abs(prev2.close - prev2.open);
  const prev2Bullish = prev2.close > prev2.open;
  if (!prev2Bullish && Math.abs(prev.close - prev.open) < prev2Body * 0.3 && isBullish && curr.close > (prev2.open + prev2.close) / 2) {
    patterns.push({ name: 'Morning Star', type: 'bullish', strength: str('strong'), priceAtDetection: price, nearSR });
  }

  // 17. Evening Star (bearish reversal)
  if (prev2Bullish && Math.abs(prev.close - prev.open) < prev2Body * 0.3 && !isBullish && curr.close < (prev2.open + prev2.close) / 2) {
    patterns.push({ name: 'Evening Star', type: 'bearish', strength: str('strong'), priceAtDetection: price, nearSR });
  }

  // 18. Three White Soldiers (strong bullish continuation)
  if (prev2Bullish && prevBullish && isBullish &&
    prev.close > prev2.close && curr.close > prev.close &&
    prev2Body > 0 && prevBody > 0 && body > 0) {
    patterns.push({ name: 'Three White Soldiers', type: 'bullish', strength: 'strong', priceAtDetection: price, nearSR });
  }

  // 19. Three Black Crows (strong bearish continuation)
  if (!prev2Bullish && !prevBullish && !isBullish &&
    prev.close < prev2.close && curr.close < prev.close &&
    prev2Body > 0 && prevBody > 0 && body > 0) {
    patterns.push({ name: 'Three Black Crows', type: 'bearish', strength: 'strong', priceAtDetection: price, nearSR });
  }

  // 20. Three Inside Up (bullish reversal confirmed)
  if (!prev2Bullish && prevBullish && Math.abs(prev.close - prev.open) < prev2Body * 0.5 &&
    prev.high < prev2.open && prev.low > prev2.close && isBullish && curr.close > prev2.open) {
    patterns.push({ name: 'Three Inside Up', type: 'bullish', strength: 'strong', priceAtDetection: price, nearSR });
  }

  // 21. Three Inside Down (bearish reversal confirmed)
  if (prev2Bullish && !prevBullish && Math.abs(prev.close - prev.open) < prev2Body * 0.5 &&
    prev.high < prev2.close && prev.low > prev2.open && !isBullish && curr.close < prev2.open) {
    patterns.push({ name: 'Three Inside Down', type: 'bearish', strength: 'strong', priceAtDetection: price, nearSR });
  }

  // 22. Abandoned Baby Bullish
  if (!prev2Bullish && prev.high < prev2.low && isBullish && curr.low > prev.high) {
    patterns.push({ name: 'Abandoned Baby Bull', type: 'bullish', strength: 'strong', priceAtDetection: price, nearSR });
  }

  // 23. Abandoned Baby Bearish
  if (prev2Bullish && prev.low > prev2.high && !isBullish && curr.high < prev.low) {
    patterns.push({ name: 'Abandoned Baby Bear', type: 'bearish', strength: 'strong', priceAtDetection: price, nearSR });
  }

  // ====== MULTI-CANDLE STRUCTURE PATTERNS ======
  if (candles.length >= 20) {
    const recent20 = candles.slice(-20);
    const highs = recent20.map(c => c.high);
    const lows = recent20.map(c => c.low);

    // 24. Double Top (bearish reversal)
    const maxH = Math.max(...highs);
    const topIndices = highs.map((h, i) => ({ h, i })).filter(x => x.h > maxH * 0.998);
    if (topIndices.length >= 2 && topIndices[topIndices.length - 1].i - topIndices[0].i >= 5) {
      const midLow = Math.min(...lows.slice(topIndices[0].i, topIndices[topIndices.length - 1].i));
      if (price < midLow) {
        patterns.push({ name: 'Double Top', type: 'bearish', strength: 'strong', priceAtDetection: price, nearSR: true });
      } else if (nearResistance) {
        patterns.push({ name: 'Double Top Forming', type: 'bearish', strength: 'moderate', priceAtDetection: price, nearSR: true });
      }
    }

    // 25. Double Bottom (bullish reversal)
    const minL = Math.min(...lows);
    const bottomIndices = lows.map((l, i) => ({ l, i })).filter(x => x.l < minL * 1.002);
    if (bottomIndices.length >= 2 && bottomIndices[bottomIndices.length - 1].i - bottomIndices[0].i >= 5) {
      const midHigh = Math.max(...highs.slice(bottomIndices[0].i, bottomIndices[bottomIndices.length - 1].i));
      if (price > midHigh) {
        patterns.push({ name: 'Double Bottom', type: 'bullish', strength: 'strong', priceAtDetection: price, nearSR: true });
      } else if (nearSupport) {
        patterns.push({ name: 'Double Bottom Forming', type: 'bullish', strength: 'moderate', priceAtDetection: price, nearSR: true });
      }
    }

    // 26. Higher Highs & Higher Lows (uptrend)
    const last4H = [highs[highs.length - 4], highs[highs.length - 3], highs[highs.length - 2], highs[highs.length - 1]];
    const last4L = [lows[lows.length - 4], lows[lows.length - 3], lows[lows.length - 2], lows[lows.length - 1]];
    if (last4H[0] < last4H[1] && last4H[1] < last4H[2] && last4H[2] < last4H[3] &&
      last4L[0] < last4L[1] && last4L[1] < last4L[2]) {
      patterns.push({ name: 'Higher Highs/Lows', type: 'bullish', strength: 'moderate', priceAtDetection: price, nearSR });
    }

    // 27. Lower Highs & Lower Lows (downtrend)
    if (last4H[0] > last4H[1] && last4H[1] > last4H[2] && last4H[2] > last4H[3] &&
      last4L[0] > last4L[1] && last4L[1] > last4L[2]) {
      patterns.push({ name: 'Lower Highs/Lows', type: 'bearish', strength: 'moderate', priceAtDetection: price, nearSR });
    }
  }

  return patterns;
}

// ============ SMC SCORING ============

export function scoreSMC(zones: SMCZone[], currentPrice: number, direction: 'BUY' | 'SELL'): number {
  if (zones.length === 0) return 30;
  let score = 30;

  for (const zone of zones) {
    const inZone = currentPrice >= zone.priceLow && currentPrice <= zone.priceHigh;
    const nearZone = Math.abs(currentPrice - (zone.priceHigh + zone.priceLow) / 2) / currentPrice < 0.005;

    if ((inZone || nearZone) && !zone.isMitigated) {
      if (direction === 'BUY' && zone.direction === 'bullish') score += 25;
      else if (direction === 'SELL' && zone.direction === 'bearish') score += 25;
      else score -= 10;

      if (zone.zoneType === 'order_block') score += 10;
      if (zone.zoneType === 'fvg') score += 5;
      if (zone.zoneType === 'liquidity') score += 15;
    }
  }

  return Math.min(100, Math.max(0, score));
}

export function scorePatterns(patterns: CandlePattern[], direction: 'BUY' | 'SELL'): number {
  if (patterns.length === 0) return 30;
  let score = 30;

  for (const p of patterns) {
    const aligns = (direction === 'BUY' && p.type === 'bullish') || (direction === 'SELL' && p.type === 'bearish');
    if (aligns) {
      score += p.strength === 'strong' ? 25 : p.strength === 'moderate' ? 15 : 8;
      if (p.nearSR) score += 10;
    } else {
      score -= 15;
    }
  }

  return Math.min(100, Math.max(0, score));
}
