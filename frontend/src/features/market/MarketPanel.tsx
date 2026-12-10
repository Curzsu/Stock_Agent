import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ToggleButton } from '../../shared/ui/ToggleButton';
import { useScrollReveal } from '../../shared/ui/useScrollReveal';
import { aggregateIndex, AVERAGE_PERIODS, indexChange, indexSeries, stockSeries, type AveragePeriod, type Candle, type MarketPeriod } from './marketData';
import { indexMarketQuery, stockMarketQuery } from './marketQueries';
import styles from './MarketPanel.module.css';

const MarketChart = lazy(() => import('./MarketChart'));
const periods = [
  ['d', '日线'],
  ['w', '周线'],
  ['m', '月线'],
] as const;
const stockAverages = [5, 20] as const;
const BASE_INDEX_DAYS = 90;
const MAX_INDEX_DAYS = 10_000;
const MIN_AGGREGATED_BARS = 22;
const stockQuoteFormat = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });

function LoadingChart({ children = '正在加载最近交易日行情…' }: { children?: string }) {
  return <p className={styles.placeholder} role="status">{children}</p>;
}

function PeriodPicker({ value, onChange, disabled }: {
  value: MarketPeriod;
  onChange: (value: MarketPeriod) => void;
  disabled?: boolean;
}) {
  return (
    <div className={styles.controls} role="group" aria-label="K 线周期">
      {periods.map(([period, label]) => (
          <ToggleButton key={period} pressed={period === value} onClick={() => onChange(period)} disabled={disabled} data-chart-control>
          {label}
        </ToggleButton>
      ))}
    </div>
  );
}

function Change({ value }: { value?: number }) {
  if (value === undefined) return <span>最近交易日收盘</span>;
  return <span data-direction={value >= 0 ? 'up' : 'down'}>{value > 0 ? '+' : ''}{value.toFixed(2)}%</span>;
}

function IndexHeading({ latest, previous, reveal, unavailable }: {
  latest?: Candle; previous?: Candle; reveal: boolean; unavailable?: boolean;
}) {
  const [heading, setHeading] = useState<HTMLElement | null>(null);
  useScrollReveal(heading, reveal);
  const change = latest && indexChange(latest.close, previous?.close);
  return (
    <header ref={setHeading} className={styles.indexHeader}>
      <h2>上证指数行情</h2>
      <div className={styles.indexTags}>
        <span data-direction={change === undefined ? undefined : change >= 0 ? 'up' : 'down'}>
          沪指 {change === undefined ? (latest ? '涨跌幅暂缺' : '—') : `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`}
        </span>
        {latest ? <time dateTime={latest.time}>最新交易日 {latest.time}</time> : <span>{unavailable ? '暂无交易日数据' : '等待行情数据'}</span>}
      </div>
    </header>
  );
}

function StockHeading({ tradeDate }: { tradeDate?: string }) {
  return (
    <header className={styles.stockHeader}>
      <h2>行情概览</h2>
      {tradeDate ? <time dateTime={tradeDate}>最新交易日 {tradeDate}</time> : <span>等待标的识别</span>}
    </header>
  );
}

type IndexHistory = { candles: Candle[]; days: number; exhausted: boolean };

function IndexMarket({ reveal }: { reveal: boolean }) {
  const [chartFrame, setChartFrame] = useState<HTMLDivElement | null>(null);
  useScrollReveal(chartFrame, reveal);
  const client = useQueryClient();
  const query = useQuery(indexMarketQuery(BASE_INDEX_DAYS));
  const [period, setPeriod] = useState<MarketPeriod>('d');
  const activePeriod = useRef<MarketPeriod>('d');
  const [history, setHistory] = useState<IndexHistory>();
  const [visibleAverages, setVisibleAverages] = useState<readonly AveragePeriod[]>(AVERAGE_PERIODS);
  const [olderStatus, setOlderStatus] = useState<'loading' | 'error'>();
  const loadingOlder = useRef(false);
  const queuedDays = useRef(0);
  const candles = history?.candles ?? query.data;
  const exhausted = history?.exhausted ?? false;
  const data = useMemo(() => candles && indexSeries(aggregateIndex(candles, period, exhausted)), [candles, period, exhausted]);

  async function loadEarlier(minDays = 0) {
    if (!candles || exhausted) return;
    if (loadingOlder.current) {
      queuedDays.current = Math.max(queuedDays.current, minDays);
      return;
    }
    let current: IndexHistory = { candles, days: history?.days ?? BASE_INDEX_DAYS, exhausted };
    let target = Math.min(MAX_INDEX_DAYS, Math.max(minDays, current.days * 2));
    loadingOlder.current = true;
    setOlderStatus('loading');
    try {
      while (!current.exhausted && target > current.days) {
        const extended = await client.fetchQuery(indexMarketQuery(target));
        const earlier = extended.filter((row) => row.time < current.candles[0].time);
        current = {
          candles: earlier.length ? [...earlier, ...current.candles] : current.candles,
          days: target,
          exhausted: !earlier.length || target === MAX_INDEX_DAYS,
        };
        setHistory(current);
        const period = activePeriod.current;
        const needsMore = !current.exhausted && period !== 'd'
          && aggregateIndex(current.candles, period, false).length < MIN_AGGREGATED_BARS;
        target = Math.min(MAX_INDEX_DAYS, Math.max(queuedDays.current, needsMore ? current.days * 2 : 0));
        queuedDays.current = 0;
      }
      setOlderStatus(undefined);
    } catch {
      setOlderStatus('error');
    } finally {
      loadingOlder.current = false;
      queuedDays.current = 0;
    }
  }

  function changePeriod(value: MarketPeriod) {
    activePeriod.current = value;
    setPeriod(value);
    const minimum = value === 'm' ? 1100 : value === 'w' ? 240 : BASE_INDEX_DAYS;
    if (minimum > (history?.days ?? BASE_INDEX_DAYS)
      || (value !== 'd' && candles && aggregateIndex(candles, value, exhausted).length < MIN_AGGREGATED_BARS)) {
      void loadEarlier(minimum);
    }
  }

  return (
    <>
      <IndexHeading latest={candles?.at(-1)} previous={candles?.at(-2)} reveal={reveal} unavailable={query.isError} />
      <div className={styles.indexControls}>
        <PeriodPicker value={period} onChange={changePeriod} disabled={!data} />
        <div className={styles.controls} role="group" aria-label="均线显示设置">
          <span>均线</span>
          {AVERAGE_PERIODS.map((window) => (
            <ToggleButton
              key={window}
              pressed={visibleAverages.includes(window)}
              onClick={() => setVisibleAverages((visible) => visible.includes(window)
                ? visible.filter((item) => item !== window) : [...visible, window])}
              data-average={window}
              disabled={!data}
              data-chart-control
            >
              MA{window}
            </ToggleButton>
          ))}
        </div>
      </div>
      <div ref={setChartFrame} className={styles.chartFrame}>
        {data ? (
          <Suspense fallback={<LoadingChart />}>
            <MarketChart variant="index" label="上证指数历史行情" data={data} period={period} visibleAverages={visibleAverages}
              canLoadEarlier={!exhausted} onReachHistory={() => void loadEarlier()} />
          </Suspense>
        ) : <LoadingChart>{query.error?.message}</LoadingChart>}
        {olderStatus === 'loading' && <p className={styles.historyLoading} role="status">正在加载更早行情…</p>}
      </div>
      {olderStatus === 'error' && <p className={styles.footnote} role="status">更早行情暂时无法加载，请稍后再次缩放重试。</p>}
    </>
  );
}

function StockMarket({ code }: { code: string }) {
  const [period, setPeriod] = useState<MarketPeriod>('d');
  const query = useQuery(stockMarketQuery(code, period, 120));
  const data = useMemo(() => query.data && stockSeries(query.data.candles), [query.data]);
  const quote = query.data?.quote;
  const tradeDate = query.data?.tradeDate;
  return (
    <>
      <StockHeading tradeDate={tradeDate} />
      <div className={styles.toolbar}>
        <div className={styles.quote}>
          <strong>{quote?.close.toFixed(2) ?? '—'}</strong>
          <Change value={quote?.change} />
        </div>
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>
      {data ? (
        <Suspense fallback={<LoadingChart />}>
          <MarketChart variant="stock" label={`${code} 历史行情`} data={data} period={period} visibleAverages={stockAverages} />
        </Suspense>
      ) : <LoadingChart>{query.error?.message}</LoadingChart>}
      {data && <ul className={styles.legend} aria-label="图表图例"><li>K 线</li><li>MA5</li><li>MA20</li><li>成交量</li></ul>}
      <dl className={styles.metrics}>
        <div><dt>市盈率 TTM</dt><dd>{quote?.pe?.toFixed(2) ?? '—'}</dd></div>
        <div><dt>市净率 MRQ</dt><dd>{quote?.pb?.toFixed(2) ?? '—'}</dd></div>
        <div><dt>换手率</dt><dd>{quote?.turnover === undefined ? '—' : `${quote.turnover.toFixed(2)}%`}</dd></div>
        <div><dt>成交量</dt><dd>{quote?.volume === undefined ? '—' : stockQuoteFormat.format(quote.volume)}</dd></div>
      </dl>
    </>
  );
}

type Props = { variant: 'index'; reveal: boolean } | { variant: 'stock'; code?: string | null };

export function MarketPanel(props: Props) {
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const isIndex = props.variant === 'index';
  const title = isIndex ? '上证指数行情' : '行情概览';
  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '120px' });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <section ref={section} className={styles.panel} data-variant={props.variant} aria-label={title}>
      {isIndex ? (
        <div className={styles.indexContent}>
          {visible ? <IndexMarket reveal={props.reveal} /> : (
            <><IndexHeading reveal={props.reveal} /><div className={styles.placeholder} aria-hidden="true" /></>
          )}
          <p className={styles.footnote}>数据来源：BaoStock · 最近交易日收盘数据，非实时行情</p>
          <p className={styles.footnote}>交易日日线通常在 17:30 左右入库，具体以数据源更新时间为准。</p>
          <p className={styles.footnote}>点击 K 线查看涨跌幅，点击图表后滚动鼠标滚轮可缩放</p>
        </div>
      ) : (
        <>
          {visible && props.code ? <StockMarket key={props.code} code={props.code} /> : (
            <><StockHeading /><LoadingChart>识别股票后载入真实 K 线</LoadingChart></>
          )}
          <p className={styles.footnote}>数据来自 BaoStock，展示最近交易日收盘行情，并非实时价格。</p>
        </>
      )}
    </section>
  );
}
