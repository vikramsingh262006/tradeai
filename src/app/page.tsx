'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { PriceQuote, DashboardStats, OHLCV } from '@/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SignalRow = any;

export default function Dashboard() {
  const [prices, setPrices] = useState<PriceQuote[]>([]);
  const [signals, setSignals] = useState<SignalRow[]>([]);
  const [news, setNews] = useState<any[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [selectedInstrument, setSelectedInstrument] = useState('XAUUSD');
  const [selectedTimeframe, setSelectedTimeframe] = useState('1h');
  const [signalFilter, setSignalFilter] = useState('all');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isLoadingPrices, setIsLoadingPrices] = useState(true);
  const [isLoadingNews, setIsLoadingNews] = useState(false);
  const [chartData, setChartData] = useState<OHLCV[]>([]);
  const [isChartLoading, setIsChartLoading] = useState(true);
  const [toasts, setToasts] = useState<{ id: number; message: string; type: string }[]>([]);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<any>(null);
  const seriesRef = useRef<any>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Phase 3-6 state
  const [soundAlerts, setSoundAlerts] = useState(true);
  const [analytics, setAnalytics] = useState<any>(null);
  const [posCalc, setPosCalc] = useState({ balance: 10000, riskPct: 1 });
  const prevSignalCountRef = useRef(0);

  // Sound alert function (Web Audio API — no audio files needed)
  const playAlertSound = useCallback((type: 'buy' | 'sell' | 'notify') => {
    if (!soundAlerts) return;
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = type === 'buy' ? 'sine' : type === 'sell' ? 'triangle' : 'square';
      osc.frequency.value = type === 'buy' ? 880 : type === 'sell' ? 440 : 660;
      gain.gain.value = 0.15;
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
      // Second chime for emphasis
      if (type !== 'notify') {
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.type = 'sine';
        osc2.frequency.value = type === 'buy' ? 1100 : 550;
        gain2.gain.value = 0.1;
        gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.6);
        osc2.start(ctx.currentTime + 0.15);
        osc2.stop(ctx.currentTime + 0.6);
      }
    } catch (e) { /* Audio not supported */ }
  }, [soundAlerts]);

  const addToast = useCallback((message: string, type: string) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
  }, []);

  // ===================== DATA FETCHING =====================

  const fetchPrices = useCallback(async () => {
    try {
      const res = await fetch('/api/prices');
      const data = await res.json();
      if (data.success && Array.isArray(data.data) && data.data.length > 0) {
        setPrices(data.data);
        setIsLoadingPrices(false);
      }
    } catch (e) { console.error('Price fetch error:', e); }
  }, []);

  const fetchSignals = useCallback(async () => {
    try {
      const res = await fetch('/api/signals');
      const data = await res.json();
      if (data.success) {
        const allSignals = data.data || [];
        setSignals(allSignals);
        const active = allSignals.filter((s: any) => s.status === 'active');
        const won = allSignals.filter((s: any) => s.status === 'won');
        const lost = allSignals.filter((s: any) => s.status === 'lost');
        const closed = [...won, ...lost];
        const winRate = closed.length > 0 ? (won.length / closed.length) * 100 : 0;
        const totalPoints = closed.reduce((sum: number, s: any) => sum + (s.points_result || 0), 0);
        // Calculate best instrument from data
        const instrumentCounts: Record<string, number> = {};
        won.forEach((s: any) => { instrumentCounts[s.instrument] = (instrumentCounts[s.instrument] || 0) + 1; });
        const bestInst = Object.entries(instrumentCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'N/A';

        const todayStr = new Date().toISOString().split('T')[0];
        const todaySignals = allSignals.filter((s: any) => s.created_at?.startsWith(todayStr));
        const todayClosed = todaySignals.filter((s: any) => s.status === 'won' || s.status === 'lost');
        const todayWon = todaySignals.filter((s: any) => s.status === 'won');

        setStats({
          totalSignals: allSignals.length,
          activeSignals: active.length,
          winRate: Math.round(winRate * 10) / 10,
          totalPoints: Math.round(totalPoints * 10) / 10,
          bestInstrument: bestInst,
          todaySignals: todaySignals.length,
          todayWinRate: todayClosed.length > 0 ? Math.round((todayWon.length / todayClosed.length) * 1000) / 10 : 0,
        });

        // 🔔 Sound alert on new signals
        if (active.length > prevSignalCountRef.current && prevSignalCountRef.current > 0) {
          const newest = active[0];
          playAlertSound(newest?.direction === 'BUY' ? 'buy' : 'sell');
          // Browser notification (with feature detection)
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(`${newest?.direction} ${newest?.instrument}`, {
              body: `Confidence: ${newest?.confidence}% | ${newest?.timeframe}`,
              icon: newest?.direction === 'BUY' ? '🟢' : '🔴',
            });
          }
        }
        prevSignalCountRef.current = active.length;
      }
    } catch (e) { console.error('Signals fetch error:', e); }
  }, [playAlertSound]);

  const fetchNews = useCallback(async () => {
    try {
      const res = await fetch('/api/news');
      const data = await res.json();
      if (data.success && data.data) setNews(data.data);
    } catch (e) { console.error('News fetch error:', e); }
  }, []);

  const fetchChartData = useCallback(async (instrument: string, timeframe: string) => {
    try {
      const res = await fetch(`/api/prices?symbol=${instrument}&timeframe=${timeframe}&type=candles`);
      const data = await res.json();
      if (data.success && Array.isArray(data.data) && data.data.length > 0) {
        setChartData(data.data);
        return data.data;
      }
    } catch (e) { console.error('Chart data error:', e); }
    return [];
  }, []);

  // ===================== CHART =====================

  const initChart = useCallback(async (candles: OHLCV[]) => {
    if (!chartContainerRef.current || candles.length === 0) return;

    const { createChart, ColorType, CandlestickSeries, HistogramSeries, LineSeries } = await import('lightweight-charts');

    // Cleanup old chart
    if (chartRef.current) {
      try { chartRef.current.remove(); } catch(e) {}
      chartRef.current = null;
      seriesRef.current = null;
    }

    const container = chartContainerRef.current;
    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#94a3b8',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.05)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.05)' },
      },
      crosshair: { mode: 0 },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.1)' },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.1)',
        timeVisible: true,
        secondsVisible: false,
      },
      width: container.clientWidth,
      height: 420,
    });

    // === CANDLESTICK SERIES ===
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderDownColor: '#ef4444',
      borderUpColor: '#10b981',
      wickDownColor: '#ef4444',
      wickUpColor: '#10b981',
    });

    const formattedData = candles.map(c => ({
      time: c.timestamp as any,
      open: c.open, high: c.high, low: c.low, close: c.close,
    }));
    series.setData(formattedData);

    // === VOLUME HISTOGRAM ===
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
    });
    chart.priceScale('vol').applyOptions({
      scaleMargins: { top: 0.85, bottom: 0 },
    });
    volumeSeries.setData(candles.map(c => ({
      time: c.timestamp as any,
      value: c.volume,
      color: c.close >= c.open ? 'rgba(16,185,129,0.25)' : 'rgba(239,68,68,0.25)',
    })));

    // === HELPER: Calculate EMA ===
    const calcEMA = (data: number[], period: number): (number | null)[] => {
      const result: (number | null)[] = [];
      const k = 2 / (period + 1);
      let ema: number | null = null;
      for (let i = 0; i < data.length; i++) {
        if (i < period - 1) { result.push(null); continue; }
        if (ema === null) {
          ema = data.slice(0, period).reduce((s, v) => s + v, 0) / period;
        } else {
          ema = data[i] * k + ema * (1 - k);
        }
        result.push(ema);
      }
      return result;
    };

    const closes = candles.map(c => c.close);

    // === EMA 20 (cyan) ===
    if (candles.length >= 20) {
      const ema20 = calcEMA(closes, 20);
      const ema20Series = chart.addSeries(LineSeries, {
        color: '#06b6d4', lineWidth: 1, priceLineVisible: false,
        lastValueVisible: false, crosshairMarkerVisible: false,
      });
      ema20Series.setData(candles.map((c, i) => ({
        time: c.timestamp as any,
        value: ema20[i] ?? undefined,
      })).filter(d => d.value !== undefined));
    }

    // === EMA 50 (yellow) ===
    if (candles.length >= 50) {
      const ema50 = calcEMA(closes, 50);
      const ema50Series = chart.addSeries(LineSeries, {
        color: '#eab308', lineWidth: 1, priceLineVisible: false,
        lastValueVisible: false, crosshairMarkerVisible: false,
      });
      ema50Series.setData(candles.map((c, i) => ({
        time: c.timestamp as any,
        value: ema50[i] ?? undefined,
      })).filter(d => d.value !== undefined));
    }

    // === EMA 200 (magenta) ===
    if (candles.length >= 200) {
      const ema200 = calcEMA(closes, 200);
      const ema200Series = chart.addSeries(LineSeries, {
        color: '#d946ef', lineWidth: 1, priceLineVisible: false,
        lastValueVisible: false, crosshairMarkerVisible: false,
      });
      ema200Series.setData(candles.map((c, i) => ({
        time: c.timestamp as any,
        value: ema200[i] ?? undefined,
      })).filter(d => d.value !== undefined));
    }

    // === BOLLINGER BANDS (blue, period 20, std 2) ===
    if (candles.length >= 20) {
      const period = 20;
      const bbUpper: { time: any; value: number }[] = [];
      const bbLower: { time: any; value: number }[] = [];
      for (let i = period - 1; i < candles.length; i++) {
        const slice = closes.slice(i - period + 1, i + 1);
        const mean = slice.reduce((s, v) => s + v, 0) / period;
        const variance = slice.reduce((s, v) => s + (v - mean) ** 2, 0) / period;
        const std = Math.sqrt(variance);
        bbUpper.push({ time: candles[i].timestamp as any, value: mean + std * 2 });
        bbLower.push({ time: candles[i].timestamp as any, value: mean - std * 2 });
      }
      const bbUpSeries = chart.addSeries(LineSeries, {
        color: 'rgba(99,102,241,0.4)', lineWidth: 1, priceLineVisible: false,
        lastValueVisible: false, crosshairMarkerVisible: false, lineStyle: 2,
      });
      bbUpSeries.setData(bbUpper);
      const bbLowSeries = chart.addSeries(LineSeries, {
        color: 'rgba(99,102,241,0.4)', lineWidth: 1, priceLineVisible: false,
        lastValueVisible: false, crosshairMarkerVisible: false, lineStyle: 2,
      });
      bbLowSeries.setData(bbLower);
    }

    // === SUPPORT / RESISTANCE LINES ===
    if (candles.length >= 20) {
      const recent = candles.slice(-50);
      const pivots: { price: number; type: 'support' | 'resistance' }[] = [];
      for (let i = 2; i < recent.length - 2; i++) {
        if (recent[i].low < recent[i - 1].low && recent[i].low < recent[i - 2].low &&
          recent[i].low < recent[i + 1].low && recent[i].low < recent[i + 2].low) {
          pivots.push({ price: recent[i].low, type: 'support' });
        }
        if (recent[i].high > recent[i - 1].high && recent[i].high > recent[i - 2].high &&
          recent[i].high > recent[i + 1].high && recent[i].high > recent[i + 2].high) {
          pivots.push({ price: recent[i].high, type: 'resistance' });
        }
      }
      // Deduplicate nearby levels
      const levels: typeof pivots = [];
      for (const p of pivots) {
        const nearby = levels.find(l => Math.abs(l.price - p.price) / p.price < 0.003);
        if (!nearby) levels.push(p);
      }
      // Draw top 3 support and top 3 resistance
      const supports = levels.filter(l => l.type === 'support').slice(-3);
      const resistances = levels.filter(l => l.type === 'resistance').slice(-3);
      for (const s of supports) {
        series.createPriceLine({
          price: s.price,
          color: 'rgba(16,185,129,0.4)',
          lineWidth: 1,
          lineStyle: 2, // dashed
          axisLabelVisible: false,
          title: 'S',
        });
      }
      for (const r of resistances) {
        series.createPriceLine({
          price: r.price,
          color: 'rgba(239,68,68,0.4)',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: false,
          title: 'R',
        });
      }
    }

    chart.timeScale().fitContent();
    chartRef.current = chart;
    seriesRef.current = series;

    // Resize handler
    // Cleanup previous ResizeObserver
    if (resizeObserverRef.current) {
      resizeObserverRef.current.disconnect();
    }
    const resizeObserver = new ResizeObserver(() => {
      if (container && chart) {
        try { chart.applyOptions({ width: container.clientWidth }); } catch(e) {}
      }
    });
    resizeObserver.observe(container);
    resizeObserverRef.current = resizeObserver;
  }, []);

  // ===================== EFFECTS =====================

  // Initial data load + auto-fetch news
  useEffect(() => {
    fetchPrices();
    fetchSignals();
    fetchNews();
    // Auto-fetch news on first load if empty
    fetch('/api/news', { method: 'POST' }).then(r => r.json()).then(data => {
      if (data.success && data.data) setNews(data.data);
    }).catch(() => {});
  }, [fetchPrices, fetchSignals, fetchNews]);
  // Refs for live chart updates (avoid useEffect dependency issues)
  const chartDataRef = useRef<OHLCV[]>([]);
  const selectedInstrumentRef = useRef(selectedInstrument);

  // Keep refs in sync
  useEffect(() => { chartDataRef.current = chartData; }, [chartData]);
  useEffect(() => { selectedInstrumentRef.current = selectedInstrument; }, [selectedInstrument]);

  // Real-time price streaming (1 second interval from Finnhub WebSocket)
  useEffect(() => {
    fetchPrices();

    const wsInterval = setInterval(async () => {
      try {
        const res = await fetch('/api/ws-prices');
        const data = await res.json();
        if (data.success && Array.isArray(data.data) && data.data.length > 0) {
          setIsLoadingPrices(false);
          setPrices(prev => {
            const merged = [...prev];
            for (const wsp of data.data) {
              const existing = merged.findIndex(p => p.instrument === wsp.instrument);
              if (existing >= 0) {
                // Only update the price; preserve daily change/changePercent from REST API
                merged[existing] = {
                  ...merged[existing],
                  price: wsp.price,
                  high: Math.max(merged[existing].high, wsp.price),
                  low: Math.min(merged[existing].low, wsp.price),
                  timestamp: wsp.timestamp,
                  // Preserve original change & changePercent from REST API
                  change: wsp.change ?? merged[existing].change,
                  changePercent: wsp.changePercent ?? merged[existing].changePercent,
                };
              } else {
                merged.push({
                  instrument: wsp.instrument,
                  price: wsp.price,
                  change: wsp.change || 0,
                  changePercent: wsp.changePercent || 0,
                  high: wsp.price,
                  low: wsp.price,
                  timestamp: wsp.timestamp,
                });
              }
            }
            return merged;
          });

          // Live update chart's last candle
          if (seriesRef.current && chartDataRef.current.length > 0) {
            const currentInstrumentPrice = data.data.find((p: any) => p.instrument === selectedInstrumentRef.current);
            if (currentInstrumentPrice) {
              try {
                const lastCandle = chartDataRef.current[chartDataRef.current.length - 1];
                seriesRef.current.update({
                  time: lastCandle.timestamp as any,
                  open: lastCandle.open,
                  high: Math.max(lastCandle.high, currentInstrumentPrice.price),
                  low: Math.min(lastCandle.low, currentInstrumentPrice.price),
                  close: currentInstrumentPrice.price,
                });
              } catch (e) { /* chart may be reinitializing */ }
            }
          }
        }
      } catch (e) { /* WebSocket endpoint may not be ready yet */ }
    }, 1000);

    const restInterval = setInterval(fetchPrices, 60000);

    return () => {
      clearInterval(wsInterval);
      clearInterval(restInterval);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll signals every 30 seconds
  useEffect(() => {
    const signalInterval = setInterval(fetchSignals, 30000);
    return () => clearInterval(signalInterval);
  }, [fetchSignals]);

  // Auto-fetch analytics when tab is active
  useEffect(() => {
    if (activeTab === 'analytics' && !analytics) {
      fetch('/api/analytics')
        .then(r => r.json())
        .then(d => { if (d.success) setAnalytics(d.data); else setAnalytics({ _error: true }); })
        .catch(() => setAnalytics({ _error: true }));
    }
  }, [activeTab, analytics]);

  // Load chart when instrument or timeframe changes
  useEffect(() => {
    setIsChartLoading(true);
    fetchChartData(selectedInstrument, selectedTimeframe).then(candles => {
      if (candles.length > 0) {
        initChart(candles);
      }
      setIsChartLoading(false);
    }).catch(() => setIsChartLoading(false));
  }, [selectedInstrument, selectedTimeframe, fetchChartData, initChart]);

  // ===================== AUTO SCAN =====================
  const [autoScan, setAutoScan] = useState(false);
  const autoScanRef = useRef<NodeJS.Timeout | null>(null);
  const isAutoScanning = useRef(false);

  useEffect(() => {
    if (autoScan) {
      addToast('🤖 Auto-scan enabled! AI will analyze all markets every 60 seconds', 'buy');

      const doScan = async () => {
        if (isAutoScanning.current) return;
        isAutoScanning.current = true;
        setIsAnalyzing(true);
        try {
          const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scanAll: true }),
          });
          const data = await res.json();
          if (data.success && data.count > 0) {
            addToast(`🤖 Auto-scan: ${data.count} new signals!`, 'buy');
            fetchSignals();
          }
        } catch (e) {
          console.error('Auto-scan error:', e);
        }
        setIsAnalyzing(false);
        isAutoScanning.current = false;
      };

      doScan();
      autoScanRef.current = setInterval(doScan, 60000);
    } else {
      if (autoScanRef.current) {
        clearInterval(autoScanRef.current);
        autoScanRef.current = null;
      }
    }

    return () => {
      if (autoScanRef.current) {
        clearInterval(autoScanRef.current);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScan]);

  // ===================== SCALP MODE =====================
  const [scalpMode, setScalpMode] = useState(false);
  const [scalpSignals, setScalpSignals] = useState<any[]>([]);
  const [isScalpScanning, setIsScalpScanning] = useState(false);
  const scalpRef = useRef<NodeJS.Timeout | null>(null);
  const isScalpRunning = useRef(false);

  useEffect(() => {
    if (scalpMode) {
      addToast('⚡ Scalp Mode ON! Scanning for quick 2-5 min trades...', 'buy');

      const doScalp = async () => {
        if (isScalpRunning.current) return;
        isScalpRunning.current = true;
        setIsScalpScanning(true);
        try {
          const res = await fetch('/api/scalp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (data.success && data.signals?.length > 0) {
            setScalpSignals(data.signals);
          } else {
            setScalpSignals(prev => prev.map(s => ({ ...s, _stale: true })));
          }
        } catch (e) {
          console.error('Scalp scan error:', e);
        }
        setIsScalpScanning(false);
        isScalpRunning.current = false;
      };

      doScalp();
      scalpRef.current = setInterval(doScalp, 30000);
    } else {
      if (scalpRef.current) {
        clearInterval(scalpRef.current);
        scalpRef.current = null;
      }
      setScalpSignals([]);
    }

    return () => {
      if (scalpRef.current) {
        clearInterval(scalpRef.current);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scalpMode]);

  // ===================== HANDLERS =====================

  const handleAnalyze = async () => {
    setIsAnalyzing(true);
    addToast('🔍 Scanning all markets... this may take 30-60 seconds', 'neutral');
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanAll: true }),
      });
      const data = await res.json();
      if (data.success && data.count > 0) {
        addToast(`✅ ${data.count} new signals generated!`, 'buy');
        await fetchSignals();
      } else {
        addToast('No signals meet the threshold right now. Try again later.', 'neutral');
      }
    } catch (e) {
      addToast('❌ Analysis failed. Check server logs.', 'sell');
    }
    setIsAnalyzing(false);
  };

  const handleFetchNews = async () => {
    setIsLoadingNews(true);
    try {
      const res = await fetch('/api/news', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        addToast(`📰 ${data.count || 0} articles fetched, ${data.saved || 0} saved`, 'buy');
        setNews(data.data || []);
      }
    } catch (e) {
      addToast('❌ News fetch failed', 'sell');
    }
    setIsLoadingNews(false);
  };

  // ===================== HELPERS =====================

  const filteredSignals = signals.filter((s: any) => {
    if (signalFilter === 'all') return true;
    if (signalFilter === 'active') return s.status === 'active';
    if (signalFilter === 'won') return s.status === 'won';
    if (signalFilter === 'lost') return s.status === 'lost';
    if (signalFilter === 'expired') return s.status === 'expired';
    return true;
  });

  const formatTime = (ts: string) => {
    if (!ts) return '';
    const diff = Date.now() - new Date(ts).getTime();
    if (diff < 0) return 'now';
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  const formatPrice = (price: number, instrument: string) => {
    if (!price) return '—';
    if (instrument === 'EURUSD' || instrument === 'GBPUSD') return price.toFixed(5);
    if (instrument === 'XRPUSD' || instrument === 'DOTUSD') return price.toFixed(4);
    return price.toFixed(2);
  };

  // ===================== RENDER HELPERS =====================

  const renderSignalCard = (signal: any, i: number) => (
    <div key={signal.id || i} className={`signal-card ${(signal.direction || '').toLowerCase()}`}>
      <div className="signal-card-top">
        <span className="signal-instrument">{signal.instrument}</span>
        <div className="signal-badges">
          <span className={`badge badge-${(signal.direction || '').toLowerCase()}`}>{signal.direction}</span>
          <span className={`badge badge-${(signal.trade_type || '').toLowerCase()}`}>{signal.trade_type}</span>
          <span className={`badge badge-${signal.status}`} style={{
            background: signal.status === 'won' ? 'var(--buy-bg)' : signal.status === 'lost' ? 'var(--sell-bg)' : signal.status === 'expired' ? 'rgba(245,158,11,0.1)' : undefined,
            color: signal.status === 'won' ? 'var(--buy-color)' : signal.status === 'lost' ? 'var(--sell-color)' : signal.status === 'expired' ? '#f59e0b' : undefined,
          }}>{signal.status === 'won' ? '✅ WON' : signal.status === 'lost' ? '❌ LOST' : signal.status === 'expired' ? '⏰ EXPIRED' : '⚡ ACTIVE'}</span>
          {signal.points_result !== null && signal.points_result !== undefined && (
            <span style={{
              padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800,
              fontFamily: "'JetBrains Mono', monospace",
              background: signal.points_result >= 0 ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)',
              color: signal.points_result >= 0 ? '#10b981' : '#ef4444',
            }}>
              {signal.points_result >= 0 ? '+' : ''}{signal.points_result} pts
            </span>
          )}
        </div>
      </div>
      <div className="signal-levels">
        <div className="level-item">
          <div className="level-label">Entry</div>
          <div className="level-value entry">{formatPrice(signal.entry_price, signal.instrument)}</div>
        </div>
        <div className="level-item">
          <div className="level-label">Take Profit</div>
          <div className="level-value tp">{formatPrice(signal.take_profit, signal.instrument)}</div>
        </div>
        <div className="level-item">
          <div className="level-label">Stop Loss</div>
          <div className="level-value sl">{formatPrice(signal.stop_loss, signal.instrument)}</div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', marginBottom: '10px' }}>
        {[
          { label: 'TA', value: signal.ta_score, color: '#3b82f6' },
          { label: 'SMC', value: signal.smc_score, color: '#8b5cf6' },
          { label: 'News', value: signal.news_score, color: '#f59e0b' },
          { label: 'DXY', value: signal.correlation_score, color: '#10b981' },
        ].map(s => (
          <div key={s.label} style={{ textAlign: 'center', fontSize: '10px' }}>
            <div style={{ color: 'var(--text-muted)', marginBottom: '2px' }}>{s.label}</div>
            <div style={{ background: `${s.color}20`, color: s.color, padding: '2px 4px', borderRadius: '4px', fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>
              {Math.round(s.value || 0)}
            </div>
          </div>
        ))}
      </div>
      <div className="signal-meta">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className="confidence-ring">
            <svg width="36" height="36" viewBox="0 0 36 36">
              <circle className="bg" cx="18" cy="18" r="15" />
              <circle className="fg" cx="18" cy="18" r="15"
                stroke={(signal.final_score || signal.confidence || 0) >= 75 ? 'var(--buy-color)' : (signal.final_score || signal.confidence || 0) >= 65 ? 'var(--accent-gold)' : 'var(--sell-color)'}
                strokeDasharray={`${(signal.final_score || signal.confidence || 0) / 100 * 94.2} 94.2`} />
            </svg>
            <span className="confidence-value">{Math.round(signal.final_score || signal.confidence || 0)}</span>
          </div>
          <div className="signal-rr">R:R <span>{signal.risk_reward?.toFixed(1) || '—'}</span></div>
        </div>
        <div className="signal-time">{signal.created_at ? formatTime(signal.created_at) : ''}</div>
      </div>
      {signal.reasoning && (
        <div style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(0,0,0,0.2)', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          💡 {signal.reasoning.substring(0, 200)}{signal.reasoning.length > 200 ? '...' : ''}
        </div>
      )}
    </div>
  );

  const renderNewsCard = (item: any, i: number) => (
    <a key={item.id || i} className="news-card" href={item.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
      <div className="news-title">{item.title}</div>
      <div className="news-meta">
        <span className="news-source">
          {item.source} • {item.published_at ? formatTime(item.published_at) : item.fetched_at ? formatTime(item.fetched_at) : ''}
        </span>
        <span className={`news-sentiment ${item.sentiment}`}>
          {item.sentiment === 'bullish' ? '🟢' : item.sentiment === 'bearish' ? '🔴' : '🟡'} {item.sentiment}
        </span>
        {(item.instruments || []).slice(0, 2).map((inst: string) => (
          <span key={inst} className="news-instrument">{inst}</span>
        ))}
      </div>
    </a>
  );

  // ===================== RENDER =====================

  return (
    <div className="app-layout">
      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <div className="logo-icon">⚡</div>
          <div>
            <h1>TradePulse</h1>
            <span>AI Trading Panel</span>
          </div>
        </div>
        <nav className="sidebar-nav">
          <button className={`nav-item ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>
            <span className="nav-icon">📊</span> Dashboard
          </button>
          <button className={`nav-item ${activeTab === 'signals' ? 'active' : ''}`} onClick={() => setActiveTab('signals')}>
            <span className="nav-icon">🎯</span> Signals
          </button>
          <button className={`nav-item ${activeTab === 'news' ? 'active' : ''}`} onClick={() => setActiveTab('news')}>
            <span className="nav-icon">📰</span> News Feed
          </button>
          <button className={`nav-item ${activeTab === 'analytics' ? 'active' : ''}`} onClick={() => {
            setActiveTab('analytics');
            fetch('/api/analytics').then(r => r.json()).then(d => { if (d.success) setAnalytics(d.data); }).catch(() => {});
          }}>
            <span className="nav-icon">📈</span> Analytics
          </button>

          <div style={{ marginTop: '16px', padding: '0 16px' }}>
            <div className="glass-card-title" style={{ marginBottom: '12px' }}>Instruments</div>
            {['XAUUSD', 'USOIL', 'EURUSD', 'GBPUSD', 'US30', 'NAS100', 'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'DOTUSD'].map(inst => (
              <button key={inst} className={`nav-item ${selectedInstrument === inst ? 'active' : ''}`}
                onClick={() => setSelectedInstrument(inst)} style={{ padding: '8px 16px', fontSize: '13px' }}>
                <span className="nav-icon" style={{ fontSize: '14px' }}>
                  {inst === 'XAUUSD' ? '🥇' : inst === 'USOIL' ? '🛢️' : inst === 'BTCUSD' ? '₿' : inst === 'ETHUSD' ? 'Ξ' : inst === 'LTCUSD' ? 'Ł' : inst === 'SOLUSD' ? '◎' : inst === 'XRPUSD' ? '✕' : inst === 'DOTUSD' ? '●' : inst.includes('USD') ? '💱' : '📊'}
                </span>
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 600 }}>{inst}</span>
              </button>
            ))}
          </div>
        </nav>
        <div className="sidebar-footer">
          <div className="connection-status">
            <div className="status-dot" style={{ background: prices.length > 0 ? 'var(--buy-color)' : 'var(--neutral-color)' }}></div>
            <span>{prices.length > 0 ? 'Live Data Connected' : 'Connecting...'}</span>
          </div>
        </div>
      </aside>

      {/* MAIN */}
      <main className="main-content">
        {/* HEADER */}
        <header className="header">
          <div className="price-ticker">
            {isLoadingPrices ? (
              <div style={{ display: 'flex', gap: '16px' }}>
                {[1, 2, 3, 4].map(i => <div key={i} className="skeleton" style={{ width: '160px', height: '38px' }} />)}
              </div>
            ) : prices.length > 0 ? prices.map(p => (
              <div key={p.instrument} className="ticker-item" onClick={() => setSelectedInstrument(p.instrument)}
                style={{ cursor: 'pointer', borderColor: selectedInstrument === p.instrument ? 'var(--accent-blue)' : undefined }}>
                <span className="ticker-name">{p.instrument}</span>
                <span className="ticker-price">{formatPrice(p.price, p.instrument)}</span>
                <span className={`ticker-change ${(p.changePercent || 0) >= 0 ? 'positive' : 'negative'}`}>
                  {(p.changePercent || 0) >= 0 ? '+' : ''}{(p.changePercent || 0).toFixed(2)}%
                </span>
              </div>
            )) : (
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', padding: '8px' }}>
                ⏳ Loading prices... (Twelve Data free tier: 8 req/min)
              </div>
            )}
          </div>
          <div className="header-actions">
            <button className="btn btn-outline btn-sm" onClick={handleFetchNews} disabled={isLoadingNews}>
              {isLoadingNews ? '⏳' : '📰'} News
            </button>
            <button
              className={`btn btn-sm ${autoScan ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setAutoScan(!autoScan)}
              style={autoScan ? {
                background: 'linear-gradient(135deg, #10b981, #059669)',
                boxShadow: '0 0 15px rgba(16, 185, 129, 0.4)',
                animation: 'pulse 2s infinite',
              } : {}}
            >
              {autoScan ? '🤖 AI On' : '🤖 AI'}
            </button>
            <button
              className={`btn btn-sm ${scalpMode ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setScalpMode(!scalpMode)}
              style={scalpMode ? {
                background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                boxShadow: '0 0 15px rgba(245, 158, 11, 0.5)',
                animation: 'pulse 1.5s infinite',
              } : {}}
            >
              {scalpMode ? (isScalpScanning ? '⚡ Finding...' : '⚡ Scalp ON') : '⚡ Scalp'}
            </button>
            <button className="btn btn-primary btn-sm" onClick={handleAnalyze} disabled={isAnalyzing}>
              {isAnalyzing ? (
                <><div className="spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} /> Scan</>
              ) : (
                <>🔍 Scan</>
              )}
            </button>
            <button
              className={`btn btn-sm ${soundAlerts ? 'btn-outline' : 'btn-outline'}`}
              onClick={() => {
                setSoundAlerts(!soundAlerts);
                if (!soundAlerts) {
                  if (typeof Notification !== 'undefined') Notification.requestPermission();
                  playAlertSound('notify');
                }
              }}
              style={soundAlerts ? { color: '#10b981', borderColor: '#10b981', boxShadow: '0 0 8px rgba(16,185,129,0.3)' } : {}}
              title={soundAlerts ? 'Sound alerts ON' : 'Sound alerts OFF'}
            >
              {soundAlerts ? '🔔' : '🔕'}
            </button>
            <button className="btn btn-outline btn-sm" onClick={() => {
              setActiveTab(activeTab === 'analytics' ? 'dashboard' : 'analytics');
              if (activeTab !== 'analytics') {
                fetch('/api/analytics').then(r => r.json()).then(d => { if (d.success) setAnalytics(d.data); });
              }
            }}
              style={activeTab === 'analytics' ? { color: '#06b6d4', borderColor: '#06b6d4' } : {}}
            >📊 Stats</button>
          </div>
        </header>

        <div className="page-content">

          {/* ==================== DASHBOARD TAB ==================== */}
          {activeTab === 'dashboard' && (
            <>
              {/* STATS */}
              <div className="stats-grid fade-in">
                <div className="stat-card">
                  <div className="stat-label">Total Signals</div>
                  <div className="stat-value">{stats?.totalSignals || 0}</div>
                  <div className="stat-change positive">All time</div>
                  <div className="stat-icon">📊</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Win Rate</div>
                  <div className="stat-value" style={{ color: (stats?.winRate || 0) >= 60 ? 'var(--buy-color)' : (stats?.winRate || 0) > 0 ? 'var(--neutral-color)' : 'var(--text-muted)' }}>
                    {stats?.winRate || 0}%
                  </div>
                  <div className={`stat-change ${(stats?.winRate || 0) >= 60 ? 'positive' : ''}`}>
                    {stats?.totalSignals === 0 ? 'No data yet' : (stats?.winRate || 0) >= 60 ? '✅ Strong' : '⚠️ Needs improvement'}
                  </div>
                  <div className="stat-icon">🏆</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Active Signals</div>
                  <div className="stat-value" style={{ color: 'var(--accent-blue)' }}>{stats?.activeSignals || 0}</div>
                  <div className="stat-change positive">Live now</div>
                  <div className="stat-icon">⚡</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Total Points</div>
                  <div className="stat-value" style={{ color: (stats?.totalPoints || 0) >= 0 ? 'var(--buy-color)' : 'var(--sell-color)' }}>
                    {(stats?.totalPoints || 0) >= 0 ? '+' : ''}{stats?.totalPoints || 0}
                  </div>
                  <div className={`stat-change ${(stats?.totalPoints || 0) >= 0 ? 'positive' : 'negative'}`}>
                    Cumulative P/L
                  </div>
                  <div className="stat-icon">💰</div>
                </div>
              </div>

              {/* MAIN GRID */}
              <div className="dashboard-grid fade-in">
                {/* LEFT: Chart + Recent Signals */}
                <div className="dashboard-left">
                  {/* CHART */}
                  <div className="chart-container">
                    <div className="chart-header">
                      <div className="chart-instrument">
                        <span>{selectedInstrument === 'XAUUSD' ? '🥇' : selectedInstrument === 'USOIL' ? '🛢️' :
                          selectedInstrument.includes('USD') && !['US30', 'NAS100'].includes(selectedInstrument) ? '💱' : '📊'}</span>
                        <span>{selectedInstrument}</span>
                        {prices.find(p => p.instrument === selectedInstrument) && (
                          <span style={{ fontSize: '14px', color: 'var(--text-secondary)', fontFamily: "'JetBrains Mono', monospace" }}>
                            {formatPrice(prices.find(p => p.instrument === selectedInstrument)!.price, selectedInstrument)}
                          </span>
                        )}
                        {/* OHLC Data */}
                        {chartData.length > 0 && (() => {
                          const last = chartData[chartData.length - 1];
                          const isUp = last.close >= last.open;
                          return (
                            <span style={{ fontSize: '11px', fontFamily: "'JetBrains Mono', monospace", display: 'flex', gap: '8px', marginLeft: '8px' }}>
                              <span style={{ color: '#94a3b8' }}>O <span style={{ color: isUp ? '#10b981' : '#ef4444' }}>{formatPrice(last.open, selectedInstrument)}</span></span>
                              <span style={{ color: '#94a3b8' }}>H <span style={{ color: '#10b981' }}>{formatPrice(last.high, selectedInstrument)}</span></span>
                              <span style={{ color: '#94a3b8' }}>L <span style={{ color: '#ef4444' }}>{formatPrice(last.low, selectedInstrument)}</span></span>
                              <span style={{ color: '#94a3b8' }}>C <span style={{ color: isUp ? '#10b981' : '#ef4444' }}>{formatPrice(last.close, selectedInstrument)}</span></span>
                            </span>
                          );
                        })()}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {/* Indicator Legend */}
                        <div style={{ display: 'flex', gap: '6px', marginRight: '8px', fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                          <span style={{ color: '#06b6d4', opacity: 0.7 }}>● EMA20</span>
                          <span style={{ color: '#eab308', opacity: 0.7 }}>● EMA50</span>
                          <span style={{ color: '#d946ef', opacity: 0.7 }}>● EMA200</span>
                          <span style={{ color: '#6366f1', opacity: 0.7 }}>● BB</span>
                          <span style={{ color: '#10b981', opacity: 0.5 }}>● Vol</span>
                        </div>
                        <div className="timeframe-selector">
                          {[
                            { label: '5M', value: '5min' },
                            { label: '15M', value: '15min' },
                            { label: '1H', value: '1h' },
                            { label: '4H', value: '4h' },
                            { label: '1D', value: '1day' },
                          ].map(tf => (
                            <button key={tf.value}
                              className={`tf-btn ${selectedTimeframe === tf.value ? 'active' : ''}`}
                              onClick={() => setSelectedTimeframe(tf.value)}>
                              {tf.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div ref={chartContainerRef} className="chart-body" id="chart-container"
                      style={chartData.length === 0 ? { display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', minHeight: '380px' } : { minHeight: '380px' }}>
                      {chartData.length === 0 && (
                        <div style={{ textAlign: 'center' }}>
                          {isChartLoading ? (
                            <>
                              <div className="spinner" style={{ width: '32px', height: '32px', margin: '0 auto 12px' }} />
                              <p style={{ fontSize: '13px' }}>Loading chart...</p>
                            </>
                          ) : (
                            <>
                              <div style={{ fontSize: '36px', marginBottom: '12px', opacity: 0.3 }}>📊</div>
                              <p style={{ fontSize: '13px', marginBottom: '10px' }}>Chart data unavailable (API rate limited)</p>
                              <button className="btn btn-sm btn-outline"
                                onClick={() => {
                                  setIsChartLoading(true);
                                  fetchChartData(selectedInstrument, selectedTimeframe).then(candles => {
                                    if (candles.length > 0) initChart(candles);
                                    setIsChartLoading(false);
                                  }).catch(() => setIsChartLoading(false));
                                }}>
                                🔄 Retry
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Recent Signals (compact) */}
                  <div className="glass-card">
                    <div className="glass-card-header">
                      <span className="glass-card-title">🎯 Recent Signals</span>
                      <button className="btn btn-sm btn-outline" onClick={() => setActiveTab('signals')}>View All →</button>
                    </div>
                    <div className="signals-panel">
                      {signals.length === 0 ? (
                        <div className="empty-state">
                          <div className="empty-icon">🎯</div>
                          <p>No signals yet. Click &quot;Scan Markets&quot; to analyze.</p>
                        </div>
                      ) : signals.slice(0, 3).map((signal: any, i: number) => renderSignalCard(signal, i))}
                    </div>
                  </div>
                </div>

                {/* RIGHT: News Panel (compact) */}
                <div>
                  <div className="glass-card" style={{ position: 'sticky', top: '20px' }}>
                    <div className="glass-card-header">
                      <span className="glass-card-title">📰 Latest News</span>
                      <button className="btn-icon" onClick={handleFetchNews} disabled={isLoadingNews} title="Refresh">
                        {isLoadingNews ? '⏳' : '🔄'}
                      </button>
                    </div>
                    <div className="news-list">
                      {news.length === 0 ? (
                        <div className="empty-state">
                          <div className="empty-icon">📰</div>
                          <p>Click &quot;Fetch News&quot; to load news.</p>
                        </div>
                      ) : news.slice(0, 10).map((item: any, i: number) => renderNewsCard(item, i))}
                    </div>
                    {news.length > 0 && (
                      <div style={{ textAlign: 'center', marginTop: '12px' }}>
                        <button className="btn btn-sm btn-outline" onClick={() => setActiveTab('news')}>
                          View All News →
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ==================== SIGNALS TAB ==================== */}
          {activeTab === 'signals' && (
            <div className="fade-in">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h2 style={{ fontSize: '22px', fontWeight: 700 }}>🎯 All Trade Signals</h2>
                <div className="signals-filter">
                  {['all', 'active', 'won', 'lost', 'expired'].map(f => (
                    <button key={f} className={`filter-btn ${signalFilter === f ? 'active' : ''}`}
                      onClick={() => setSignalFilter(f)}>
                      {f === 'all' ? `All (${signals.length})` : f === 'active' ? `⚡ Active (${signals.filter((s:any)=>s.status==='active').length})` : f === 'won' ? `✅ Won (${signals.filter((s:any)=>s.status==='won').length})` : f === 'lost' ? `❌ Lost (${signals.filter((s:any)=>s.status==='lost').length})` : `⏰ Expired (${signals.filter((s:any)=>s.status==='expired').length})`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="signals-panel">
                {filteredSignals.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">🎯</div>
                    <p>{signals.length === 0
                      ? 'No signals generated yet. Go to Dashboard and click "Scan Markets".'
                      : 'No signals match this filter.'
                    }</p>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: '16px' }}>
                    {filteredSignals.map((signal: any, i: number) => renderSignalCard(signal, i))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== NEWS TAB ==================== */}
          {activeTab === 'news' && (
            <div className="fade-in">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h2 style={{ fontSize: '22px', fontWeight: 700 }}>📰 Market News Feed</h2>
                <button className="btn btn-primary" onClick={handleFetchNews} disabled={isLoadingNews}>
                  {isLoadingNews ? '⏳ Fetching...' : '🔄 Refresh News'}
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: '12px' }}>
                {news.length === 0 ? (
                  <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
                    <div className="empty-icon">📰</div>
                    <p>No news articles loaded yet. Click &quot;Refresh News&quot; to fetch from Finnhub, NewsAPI &amp; Alpha Vantage.</p>
                  </div>
                ) : news.map((item: any, i: number) => renderNewsCard(item, i))}
              </div>
            </div>
          )}


        </div>
      </main>

      {/* SCALP MODE FLOATING PANEL */}
      {scalpMode && scalpSignals.length > 0 && (
        <div style={{
          position: 'fixed',
          bottom: '20px',
          left: 'calc(var(--sidebar-width) + 20px)',
          right: '20px',
          background: 'linear-gradient(135deg, rgba(17,24,39,0.95), rgba(30,41,59,0.95))',
          border: '1px solid rgba(245, 158, 11, 0.4)',
          borderRadius: '16px',
          padding: '16px 20px',
          backdropFilter: 'blur(20px)',
          boxShadow: '0 -4px 30px rgba(0,0,0,0.5), 0 0 20px rgba(245, 158, 11, 0.15)',
          zIndex: 200,
          maxHeight: '300px',
          overflowY: 'auto',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '16px', fontWeight: 700, color: '#f59e0b' }}>⚡ Scalp Trades</span>
              <span style={{
                fontSize: '10px', padding: '3px 8px', borderRadius: '6px',
                background: 'rgba(245,158,11,0.15)', color: '#f59e0b', fontWeight: 700,
                animation: 'pulse 1.5s infinite',
              }}>
                {isScalpScanning ? 'SCANNING...' : 'LIVE'} • Hold: 2-5 min
              </span>
            </div>
            <button className="btn-icon" onClick={() => setScalpMode(false)} style={{ width: '28px', height: '28px', fontSize: '12px' }}>✕</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '10px' }}>
            {scalpSignals.map((s: any, i: number) => (
              <div key={i} style={{
                background: s.direction === 'BUY' ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
                border: `1px solid ${s.direction === 'BUY' ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`,
                borderRadius: '12px',
                padding: '12px',
                opacity: s._stale ? 0.5 : 1,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 700, fontSize: '14px' }}>{s.instrument}</span>
                    <span style={{
                      padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700,
                      background: s.direction === 'BUY' ? 'var(--buy-bg)' : 'var(--sell-bg)',
                      color: s.direction === 'BUY' ? 'var(--buy-color)' : 'var(--sell-color)',
                    }}>{s.direction}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(139,92,246,0.15)', color: '#8b5cf6', fontWeight: 700 }}>
                      {s.confidence}%
                    </span>
                    <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(245,158,11,0.15)', color: '#f59e0b', fontWeight: 700 }}>
                      R:R {s.riskReward}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontSize: '11px', fontFamily: "'JetBrains Mono', monospace" }}>
                  <div style={{ textAlign: 'center', padding: '4px', borderRadius: '6px', background: 'rgba(0,0,0,0.2)' }}>
                    <div style={{ color: 'var(--text-muted)', fontSize: '9px', marginBottom: '2px' }}>ENTRY</div>
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{formatPrice(s.entryPrice, s.instrument)}</div>
                  </div>
                  <div style={{ textAlign: 'center', padding: '4px', borderRadius: '6px', background: 'rgba(16,185,129,0.1)' }}>
                    <div style={{ color: 'var(--text-muted)', fontSize: '9px', marginBottom: '2px' }}>TP</div>
                    <div style={{ fontWeight: 700, color: 'var(--buy-color)' }}>{formatPrice(s.takeProfit, s.instrument)}</div>
                  </div>
                  <div style={{ textAlign: 'center', padding: '4px', borderRadius: '6px', background: 'rgba(239,68,68,0.1)' }}>
                    <div style={{ color: 'var(--text-muted)', fontSize: '9px', marginBottom: '2px' }}>SL</div>
                    <div style={{ fontWeight: 700, color: 'var(--sell-color)' }}>{formatPrice(s.stopLoss, s.instrument)}</div>
                  </div>
                </div>
                {s.reasoning && (
                  <div style={{ marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    💡 {s.reasoning}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TOASTS + ANALYTICS OVERLAY */}

      {/* ANALYTICS TAB */}
      {activeTab === 'analytics' && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)',
          zIndex: 1000, overflow: 'auto', padding: '24px',
        }}>
          <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#e2e8f0' }}>📊 Performance Analytics</h2>
              <button className="btn btn-outline btn-sm" onClick={() => setActiveTab('dashboard')}>✕ Close</button>
            </div>

            {!analytics ? (
              <div style={{ textAlign: 'center', padding: '60px', color: 'var(--text-muted)' }}>
                <div className="spinner" style={{ width: '32px', height: '32px', margin: '0 auto 12px' }} />
                <p>Loading analytics...</p>
                <button className="btn btn-sm btn-outline" style={{ marginTop: '16px' }}
                  onClick={() => {
                    fetch('/api/analytics')
                      .then(r => r.json())
                      .then(d => { if (d.success) setAnalytics(d.data); else setAnalytics({ _error: true }); })
                      .catch(() => setAnalytics({ _error: true }));
                  }}>
                  🔄 Retry
                </button>
              </div>
            ) : analytics._error ? (
              <div style={{ textAlign: 'center', padding: '60px', color: 'var(--text-muted)' }}>
                <div style={{ fontSize: '40px', marginBottom: '12px', opacity: 0.3 }}>⚠️</div>
                <p>Failed to load analytics</p>
                <button className="btn btn-sm btn-primary" style={{ marginTop: '16px' }}
                  onClick={() => {
                    setAnalytics(null);
                    fetch('/api/analytics')
                      .then(r => r.json())
                      .then(d => { if (d.success) setAnalytics(d.data); else setAnalytics({ _error: true }); })
                      .catch(() => setAnalytics({ _error: true }));
                  }}>
                  🔄 Try Again
                </button>
              </div>
            ) : (
              <>
                {/* OVERVIEW CARDS */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                  {[
                    { label: 'Win Rate', value: `${analytics.overview.winRate}%`, color: analytics.overview.winRate >= 60 ? '#10b981' : '#ef4444', icon: '🎯' },
                    { label: 'Total P/L', value: analytics.overview.totalPoints > 0 ? `+${analytics.overview.totalPoints}` : analytics.overview.totalPoints, color: analytics.overview.totalPoints >= 0 ? '#10b981' : '#ef4444', icon: '💰' },
                    { label: 'Profit Factor', value: analytics.overview.profitFactor, color: analytics.overview.profitFactor >= 1.5 ? '#10b981' : '#eab308', icon: '📈' },
                    { label: 'Max Drawdown', value: analytics.overview.maxDrawdown, color: '#ef4444', icon: '📉' },
                    { label: 'Avg Win', value: `+${analytics.overview.avgWin}`, color: '#10b981', icon: '✅' },
                    { label: 'Avg Loss', value: `-${analytics.overview.avgLoss}`, color: '#ef4444', icon: '❌' },
                    { label: 'Total Trades', value: analytics.overview.closedSignals, color: '#06b6d4', icon: '📋' },
                    { label: 'Active Now', value: analytics.overview.activeSignals, color: '#8b5cf6', icon: '⚡' },
                  ].map((card, i) => (
                    <div key={i} className="stat-card" style={{ padding: '14px', position: 'relative' }}>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>{card.label}</div>
                      <div style={{ fontSize: '20px', fontWeight: 800, color: card.color, fontFamily: "'JetBrains Mono', monospace" }}>{card.value}</div>
                      <div style={{ position: 'absolute', top: '10px', right: '10px', fontSize: '18px', opacity: 0.3 }}>{card.icon}</div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '20px' }}>
                  {/* WIN RATE BY INSTRUMENT */}
                  <div className="stat-card" style={{ padding: '16px' }}>
                    <h3 style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '12px', fontWeight: 700 }}>Win Rate by Instrument</h3>
                    {Object.entries(analytics.instrumentStats).length === 0 ? (
                      <p style={{ color: 'var(--text-muted)', fontSize: '12px' }}>No closed trades yet</p>
                    ) : Object.entries(analytics.instrumentStats).map(([name, s]: [string, any]) => {
                      const wr = s.total > 0 ? Math.round((s.won / s.total) * 100) : 0;
                      return (
                        <div key={name} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                          <span style={{ width: '70px', fontSize: '11px', fontWeight: 700, color: '#e2e8f0' }}>{name}</span>
                          <div style={{ flex: 1, height: '8px', borderRadius: '4px', background: 'rgba(255,255,255,0.05)', overflow: 'hidden' }}>
                            <div style={{ width: `${wr}%`, height: '100%', borderRadius: '4px', background: wr >= 60 ? '#10b981' : wr >= 40 ? '#eab308' : '#ef4444', transition: 'width 0.5s' }} />
                          </div>
                          <span style={{ width: '40px', fontSize: '11px', fontWeight: 700, color: wr >= 60 ? '#10b981' : '#eab308', textAlign: 'right' }}>{wr}%</span>
                          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>({s.total})</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* DIRECTION + POSITION CALCULATOR */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {/* Direction Stats */}
                    <div className="stat-card" style={{ padding: '14px' }}>
                      <h3 style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '10px', fontWeight: 700 }}>Direction Performance</h3>
                      <div style={{ display: 'flex', gap: '12px' }}>
                        <div style={{ flex: 1, padding: '10px', borderRadius: '8px', background: 'rgba(16,185,129,0.1)', textAlign: 'center' }}>
                          <div style={{ fontSize: '10px', color: '#10b981', marginBottom: '4px' }}>🟢 BUY</div>
                          <div style={{ fontSize: '18px', fontWeight: 800, color: '#10b981' }}>
                            {analytics.directionStats.BUY.total > 0 ? Math.round((analytics.directionStats.BUY.won / analytics.directionStats.BUY.total) * 100) : 0}%
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{analytics.directionStats.BUY.total} trades</div>
                        </div>
                        <div style={{ flex: 1, padding: '10px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', textAlign: 'center' }}>
                          <div style={{ fontSize: '10px', color: '#ef4444', marginBottom: '4px' }}>🔴 SELL</div>
                          <div style={{ fontSize: '18px', fontWeight: 800, color: '#ef4444' }}>
                            {analytics.directionStats.SELL.total > 0 ? Math.round((analytics.directionStats.SELL.won / analytics.directionStats.SELL.total) * 100) : 0}%
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{analytics.directionStats.SELL.total} trades</div>
                        </div>
                      </div>
                    </div>

                    {/* Position Size Calculator */}
                    <div className="stat-card" style={{ padding: '14px' }}>
                      <h3 style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '10px', fontWeight: 700 }}>🧮 Position Calculator</h3>
                      <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                        <div style={{ flex: 1 }}>
                          <label style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>Account Balance ($)</label>
                          <input type="number" value={posCalc.balance}
                            onChange={e => setPosCalc(p => ({ ...p, balance: Number(e.target.value) }))}
                            style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(148,163,184,0.15)', background: 'rgba(0,0,0,0.3)', color: '#e2e8f0', fontSize: '12px', outline: 'none' }} />
                        </div>
                        <div style={{ flex: 1 }}>
                          <label style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>Risk per Trade (%)</label>
                          <input type="number" value={posCalc.riskPct} step="0.5" min="0.5" max="5"
                            onChange={e => setPosCalc(p => ({ ...p, riskPct: Number(e.target.value) }))}
                            style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(148,163,184,0.15)', background: 'rgba(0,0,0,0.3)', color: '#e2e8f0', fontSize: '12px', outline: 'none' }} />
                        </div>
                      </div>
                      <div style={{ background: 'rgba(99,102,241,0.1)', borderRadius: '8px', padding: '10px', textAlign: 'center' }}>
                        <div style={{ fontSize: '10px', color: '#94a3b8', marginBottom: '4px' }}>Risk Amount per Trade</div>
                        <div style={{ fontSize: '22px', fontWeight: 800, color: '#6366f1', fontFamily: "'JetBrains Mono', monospace" }}>
                          ${(posCalc.balance * posCalc.riskPct / 100).toFixed(2)}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>
                          Max {Math.floor(100 / posCalc.riskPct)} trades before {posCalc.riskPct * Math.floor(100 / posCalc.riskPct)}% loss
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* EQUITY CURVE */}
                {analytics.equityCurve.length > 0 && (
                  <div className="stat-card" style={{ padding: '16px', marginBottom: '16px' }}>
                    <h3 style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '12px', fontWeight: 700 }}>Equity Curve (Cumulative P/L)</h3>
                    <div style={{ display: 'flex', alignItems: 'end', gap: '2px', height: '80px' }}>
                      {analytics.equityCurve.slice(-50).map((point: any, i: number) => {
                        const max = Math.max(...analytics.equityCurve.slice(-50).map((p: any) => Math.abs(p.cumPL)));
                        const height = max > 0 ? Math.abs(point.cumPL) / max * 70 : 0;
                        return (
                          <div key={i} style={{
                            flex: 1, minWidth: '3px', height: `${Math.max(4, height)}px`,
                            background: point.cumPL >= 0 ? '#10b981' : '#ef4444',
                            borderRadius: '2px 2px 0 0', opacity: 0.8,
                            transition: 'height 0.3s',
                          }} title={`${point.date}: ${point.cumPL > 0 ? '+' : ''}${point.cumPL}`} />
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* BEST/WORST */}
                <div style={{ display: 'flex', gap: '12px' }}>
                  {analytics.overview.bestInstrument && (
                    <div className="stat-card" style={{ flex: 1, padding: '14px', textAlign: 'center' }}>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>🏆 Best Instrument</div>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
                        {analytics.overview.bestInstrument.name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#10b981' }}>{analytics.overview.bestInstrument.winRate}% win rate</div>
                    </div>
                  )}
                  {analytics.overview.worstInstrument && (
                    <div className="stat-card" style={{ flex: 1, padding: '14px', textAlign: 'center' }}>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>⚠️ Needs Work</div>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: '#ef4444', marginTop: '4px' }}>
                        {analytics.overview.worstInstrument.name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#ef4444' }}>{analytics.overview.worstInstrument.winRate}% win rate</div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      <div className="toast-container">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}`}>
            <div style={{ fontWeight: 600, fontSize: '13px' }}>{t.message}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
