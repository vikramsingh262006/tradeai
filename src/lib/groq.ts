import { GroqAnalysis, Instrument, NewsArticle, TechnicalIndicators, CandlePattern, SMCZone, DivergenceSignal, MarketRegime } from '@/types';

const GROQ_KEY = process.env.GROQ_API_KEY!;
const MODEL = 'llama-3.3-70b-versatile';

export async function analyzeWithGroq(params: {
  instrument: Instrument;
  currentPrice: number;
  indicators: TechnicalIndicators;
  patterns: CandlePattern[];
  smcZones: SMCZone[];
  divergences: DivergenceSignal[];
  news: NewsArticle[];
  marketRegime: MarketRegime;
  supportLevels: number[];
  resistanceLevels: number[];
}): Promise<GroqAnalysis | null> {
  const { instrument, currentPrice, indicators, patterns, smcZones, divergences, news, marketRegime, supportLevels, resistanceLevels } = params;

  const newsContext = news.slice(0, 5).map(n => `[${n.sentiment.toUpperCase()}] ${n.title}`).join('\n');
  const patternContext = patterns.map(p => `${p.name} (${p.type}, ${p.strength}${p.nearSR ? ', near S/R' : ''})`).join(', ') || 'None';
  const smcContext = smcZones.map(z => `${z.zoneType} (${z.direction}) at ${z.priceLow}-${z.priceHigh}`).join(', ') || 'None';
  const divContext = divergences.map(d => `${d.type} ${d.indicator} divergence (${d.strength})`).join(', ') || 'None';

  const prompt = `You are an expert forex trader analyzing ${instrument} for potential trade setups.

CURRENT DATA:
- Price: ${currentPrice}
- Market Regime: ${marketRegime}
- RSI: ${indicators.rsi?.toFixed(1) || 'N/A'}
- MACD: Line=${indicators.macd?.line.toFixed(4) || 'N/A'}, Signal=${indicators.macd?.signal.toFixed(4) || 'N/A'}, Hist=${indicators.macd?.histogram.toFixed(4) || 'N/A'}
- Bollinger Bands: Upper=${indicators.bollingerBands?.upper.toFixed(2) || 'N/A'}, Middle=${indicators.bollingerBands?.middle.toFixed(2) || 'N/A'}, Lower=${indicators.bollingerBands?.lower.toFixed(2) || 'N/A'}
- EMA: 20=${indicators.ema20?.toFixed(2) || 'N/A'}, 50=${indicators.ema50?.toFixed(2) || 'N/A'}, 200=${indicators.ema200?.toFixed(2) || 'N/A'}
- ADX: ${indicators.adx?.toFixed(1) || 'N/A'}
- ATR: ${indicators.atr?.toFixed(4) || 'N/A'}
- Support Levels: ${supportLevels.join(', ') || 'N/A'}
- Resistance Levels: ${resistanceLevels.join(', ') || 'N/A'}

PATTERNS: ${patternContext}
SMC ZONES: ${smcContext}
DIVERGENCES: ${divContext}

RECENT NEWS:
${newsContext || 'No recent news'}

INSTRUCTIONS:
Analyze ALL the data above and determine if there is a high-probability trade setup.
Consider multi-timeframe confluence, divergences, SMC zones, and news sentiment.
Only recommend a trade if confidence is above 60%.

Respond ONLY with valid JSON (no markdown):
{
  "instrument": "${instrument}",
  "direction": "BUY" or "SELL" or "NONE",
  "tradeType": "SCALP" or "SWING",
  "confidence": 0-100,
  "reasoning": "Brief explanation of why",
  "entryPrice": number,
  "takeProfit": number,
  "stopLoss": number
}`;

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
        max_tokens: 500,
      }),
    });

    if (!res.ok) {
      console.error('Groq API error:', res.status, await res.text());
      return null;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';

    // Extract JSON from response
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);
    if (parsed.direction === 'NONE') return null;

    return {
      instrument: parsed.instrument,
      direction: parsed.direction,
      tradeType: parsed.tradeType || 'SCALP',
      confidence: parsed.confidence || 50,
      reasoning: parsed.reasoning || '',
      entryPrice: parsed.entryPrice || currentPrice,
      takeProfit: parsed.takeProfit || 0,
      stopLoss: parsed.stopLoss || 0,
    };
  } catch (e) {
    console.error('Groq analysis error:', e);
    return null;
  }
}
