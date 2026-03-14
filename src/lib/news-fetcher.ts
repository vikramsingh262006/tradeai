import { NewsArticle, Sentiment } from '@/types';

const FINNHUB_KEY = process.env.FINNHUB_API_KEY!;
const NEWS_API_KEY = process.env.NEWS_API_KEY!;
const ALPHA_VANTAGE_KEY = process.env.ALPHA_VANTAGE_API_KEY!;

const FOREX_KEYWORDS = ['gold', 'XAUUSD', 'crude oil', 'WTI', 'forex', 'dollar', 'DXY', 'FOMC', 'NFP', 'CPI', 'interest rate', 'inflation', 'federal reserve', 'ECB', 'oil price', 'commodity'];

function classifySentiment(text: string): { sentiment: Sentiment; score: number } {
  const lower = (text || '').toLowerCase();
  const bullish = ['surge', 'rally', 'bullish', 'rise', 'gain', 'up', 'high', 'positive', 'growth', 'strong', 'buy', 'soar', 'jump', 'boost', 'recovery', 'breakout'];
  const bearish = ['crash', 'drop', 'bearish', 'fall', 'loss', 'down', 'low', 'negative', 'decline', 'weak', 'sell', 'plunge', 'slump', 'recession', 'collapse'];
  let score = 0;
  bullish.forEach(w => { if (lower.includes(w)) score += 0.15; });
  bearish.forEach(w => { if (lower.includes(w)) score -= 0.15; });
  score = Math.max(-1, Math.min(1, score));
  const sentiment: Sentiment = score > 0.1 ? 'bullish' : score < -0.1 ? 'bearish' : 'neutral';
  return { sentiment, score: Math.round(score * 100) / 100 };
}

function detectInstruments(text: string): string[] {
  const lower = (text || '').toLowerCase();
  const instruments: string[] = [];
  if (lower.includes('gold') || lower.includes('xau')) instruments.push('XAUUSD');
  if (lower.includes('crude') || lower.includes('oil') || lower.includes('wti') || lower.includes('brent')) instruments.push('USOIL');
  if (lower.includes('euro') || lower.includes('eur/usd') || lower.includes('eurusd')) instruments.push('EURUSD');
  if (lower.includes('pound') || lower.includes('gbp') || lower.includes('sterling')) instruments.push('GBPUSD');
  if (lower.includes('dow') || lower.includes('us30') || lower.includes('djia')) instruments.push('US30');
  if (lower.includes('nasdaq') || lower.includes('nas100') || lower.includes('tech stock')) instruments.push('NAS100');
  // Crypto
  if (lower.includes('bitcoin') || lower.includes('btc')) instruments.push('BTCUSD');
  if (lower.includes('ethereum') || lower.includes('eth') || lower.includes('ether')) instruments.push('ETHUSD');
  if (lower.includes('litecoin') || lower.includes('ltc')) instruments.push('LTCUSD');
  if (lower.includes('solana') || lower.includes('sol')) instruments.push('SOLUSD');
  if (lower.includes('ripple') || lower.includes('xrp')) instruments.push('XRPUSD');
  if (lower.includes('polkadot') || lower.includes('dot')) instruments.push('DOTUSD');
  if (lower.includes('crypto') || lower.includes('blockchain') || lower.includes('defi')) {
    if (!instruments.includes('BTCUSD')) instruments.push('BTCUSD');
    if (!instruments.includes('ETHUSD')) instruments.push('ETHUSD');
  }
  if (lower.includes('dollar') || lower.includes('dxy') || lower.includes('fed') || lower.includes('fomc') || lower.includes('nfp') || lower.includes('cpi')) {
    if (instruments.length === 0) instruments.push('XAUUSD', 'USOIL', 'EURUSD', 'BTCUSD');
  }
  return [...new Set(instruments)];
}

async function fetchFinnhubNews(): Promise<NewsArticle[]> {
  try {
    // Fetch from multiple categories for more coverage
    const categories = ['general', 'forex'];
    const allItems: any[] = [];
    
    for (const cat of categories) {
      try {
        const res = await fetch(`https://finnhub.io/api/v1/news?category=${cat}&token=${FINNHUB_KEY}`, {
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) allItems.push(...data);
        }
      } catch (e) {
        console.error(`Finnhub ${cat} error:`, e);
      }
    }

    return allItems.slice(0, 30).map((item: any) => {
      const text = `${item.headline || ''} ${item.summary || ''}`;
      const { sentiment, score } = classifySentiment(text);
      const instruments = detectInstruments(text);
      if (instruments.length === 0) return null; // Skip non-relevant news
      return {
        title: item.headline || 'No title',
        summary: (item.summary || '').substring(0, 300),
        source: 'Finnhub',
        url: item.url || '',
        sentiment,
        sentimentScore: score,
        relevanceScore: 0.7,
        instruments,
        publishedAt: item.datetime ? new Date(item.datetime * 1000).toISOString() : new Date().toISOString(),
      };
    }).filter(Boolean) as NewsArticle[];
  } catch (e) {
    console.error('Finnhub fetch error:', e);
    return [];
  }
}

async function fetchNewsAPI(): Promise<NewsArticle[]> {
  try {
    const q = encodeURIComponent('forex gold crude oil trading market');
    const res = await fetch(`https://newsapi.org/v2/everything?q=${q}&language=en&sortBy=publishedAt&pageSize=15&apiKey=${NEWS_API_KEY}`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.articles || []).map((item: any) => {
      const text = `${item.title} ${item.description}`;
      const { sentiment, score } = classifySentiment(text);
      return {
        title: item.title,
        summary: item.description?.substring(0, 300) || '',
        source: 'NewsAPI',
        url: item.url,
        sentiment,
        sentimentScore: score,
        relevanceScore: 0.6,
        instruments: detectInstruments(text),
        publishedAt: item.publishedAt,
      };
    });
  } catch (e) {
    console.error('NewsAPI fetch error:', e);
    return [];
  }
}

async function fetchAlphaVantageNews(): Promise<NewsArticle[]> {
  try {
    const res = await fetch(`https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=FOREX:EUR,COMMODITY:WTI,COMMODITY:XAU&apikey=${ALPHA_VANTAGE_KEY}`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.feed || []).slice(0, 10).map((item: any) => {
      const score = parseFloat(item.overall_sentiment_score || '0');
      const sentiment: Sentiment = score > 0.15 ? 'bullish' : score < -0.15 ? 'bearish' : 'neutral';
      return {
        title: item.title,
        summary: item.summary?.substring(0, 300) || '',
        source: 'AlphaVantage',
        url: item.url,
        sentiment,
        sentimentScore: Math.round(score * 100) / 100,
        relevanceScore: parseFloat(item.relevance_score || '0.5'),
        instruments: detectInstruments(`${item.title} ${item.summary}`),
        publishedAt: item.time_published ? formatAVDate(item.time_published) : new Date().toISOString(),
      };
    });
  } catch (e) {
    console.error('AlphaVantage fetch error:', e);
    return [];
  }
}

function formatAVDate(dateStr: string): string {
  try {
    const y = dateStr.substring(0, 4);
    const m = dateStr.substring(4, 6);
    const d = dateStr.substring(6, 8);
    const h = dateStr.substring(9, 11);
    const min = dateStr.substring(11, 13);
    return new Date(`${y}-${m}-${d}T${h}:${min}:00Z`).toISOString();
  } catch {
    return new Date().toISOString();
  }
}

function deduplicateNews(articles: NewsArticle[]): NewsArticle[] {
  const seen = new Set<string>();
  return articles.filter(a => {
    const key = a.title.toLowerCase().substring(0, 60);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function fetchAllNews(): Promise<NewsArticle[]> {
  const [finnhub, newsApi, alphaVantage] = await Promise.all([
    fetchFinnhubNews(),
    fetchNewsAPI(),
    fetchAlphaVantageNews(),
  ]);
  const all = [...finnhub, ...newsApi, ...alphaVantage];
  return deduplicateNews(all).sort((a, b) =>
    new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
}
