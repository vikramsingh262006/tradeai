// ============ INSTRUMENT & MARKET TYPES ============

export type Instrument = 'XAUUSD' | 'USOIL' | 'EURUSD' | 'GBPUSD' | 'US30' | 'NAS100' | 'BTCUSD' | 'ETHUSD' | 'LTCUSD' | 'SOLUSD' | 'XRPUSD' | 'DOTUSD';

export type Direction = 'BUY' | 'SELL';

export type TradeType = 'SCALP' | 'SWING';

export type Timeframe = '1min' | '5min' | '15min' | '30min' | '1h' | '4h' | '1day' | '1week';

export type MarketRegime = 'trending' | 'ranging' | 'volatile';

export type TradingSession = 'asian' | 'london' | 'newyork' | 'london_ny_overlap';

export type SignalStatus = 'active' | 'won' | 'lost' | 'expired';

export type Sentiment = 'bullish' | 'bearish' | 'neutral';

export type SMCZoneType = 'order_block' | 'fvg' | 'liquidity';

export type PatternStrength = 'weak' | 'moderate' | 'strong';

export type EventImpact = 'low' | 'medium' | 'high';

// ============ DATA MODELS ============

export interface OHLCV {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  timestamp: number;
}

export interface PriceQuote {
  instrument: Instrument;
  price: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  timestamp: number;
}

export interface NewsArticle {
  id?: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  sentiment: Sentiment;
  sentimentScore: number;
  relevanceScore: number;
  instruments: string[];
  publishedAt: string;
  fetchedAt?: string;
}

export interface TechnicalIndicators {
  rsi: number | null;
  macd: { line: number; signal: number; histogram: number } | null;
  bollingerBands: { upper: number; middle: number; lower: number } | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  adx: number | null;
  atr: number | null;
}

export interface CandlePattern {
  name: string;
  type: 'bullish' | 'bearish';
  strength: PatternStrength;
  priceAtDetection: number;
  nearSR: boolean;
}

export interface SMCZone {
  id?: string;
  instrument: string;
  timeframe: string;
  zoneType: SMCZoneType;
  direction: 'bullish' | 'bearish';
  priceHigh: number;
  priceLow: number;
  isMitigated: boolean;
}

export interface DivergenceSignal {
  type: 'bullish' | 'bearish' | 'hidden_bullish' | 'hidden_bearish';
  indicator: 'RSI' | 'MACD';
  strength: PatternStrength;
}

export interface FibonacciLevels {
  level_0: number;
  level_236: number;
  level_382: number;
  level_500: number;
  level_618: number;
  level_786: number;
  level_1000: number;
  level_1272: number;
  level_1618: number;
}

export interface SignalScoring {
  taScore: number;
  smcScore: number;
  patternScore: number;
  confluenceScore: number;
  newsScore: number;
  correlationScore: number;
  calendarScore: number;
  finalScore: number;
}

export interface TradeSignal {
  id?: string;
  instrument: Instrument;
  direction: Direction;
  tradeType: TradeType;
  timeframe: Timeframe;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  confidence: number;
  winRate: number;
  riskReward: number;
  pointsTarget: number;
  pointsResult?: number;
  scoring: SignalScoring;
  reasoning: string;
  indicatorsUsed: string[];
  patternsFound: string[];
  smcZones: string[];
  divergences: string[];
  fibLevels: number[];
  marketRegime: MarketRegime;
  session: TradingSession;
  backtestWinCount?: number;
  backtestTotal?: number;
  newsIds: string[];
  status: SignalStatus;
  createdAt: string;
  closedAt?: string;
}

export interface EconomicEvent {
  id?: string;
  title: string;
  country: string;
  impact: EventImpact;
  forecast: string;
  previous: string;
  actual: string;
  eventTime: string;
}

export interface PerformanceLog {
  date: string;
  instrument: string;
  totalSignals: number;
  wins: number;
  losses: number;
  totalPoints: number;
  equity: number;
  avgRR: number;
}

// ============ API RESPONSE TYPES ============

export interface GroqAnalysis {
  instrument: string;
  direction: Direction;
  tradeType: TradeType;
  confidence: number;
  reasoning: string;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
}

export interface ConfluenceResult {
  trendLayer: { direction: Direction | null; timeframe: string; confidence: number };
  momentumLayer: { direction: Direction | null; timeframe: string; confidence: number };
  entryLayer: { direction: Direction | null; timeframe: string; confidence: number };
  allAgree: boolean;
  overallDirection: Direction | null;
}

export interface CorrelationCheck {
  dxyDirection: 'up' | 'down' | 'neutral';
  dxyStrength: number;
  confirms: boolean;
  reason: string;
}

// ============ COMPONENT PROPS ============

export interface DashboardStats {
  totalSignals: number;
  activeSignals: number;
  winRate: number;
  totalPoints: number;
  bestInstrument: string;
  todaySignals: number;
  todayWinRate: number;
}
