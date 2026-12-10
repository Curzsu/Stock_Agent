import { CrosshairMode, TickMarkType, createChart, type LogicalRange, type MouseEventParams, type TickMarkFormatter } from 'lightweight-charts';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { constrainRange, zoomFromRight } from './chartRange';
import { AVERAGE_PERIODS, indexChange, indexYearBoundaries, type AveragePeriod, type MarketPeriod, type MarketSeries } from './marketData';
import styles from './MarketPanel.module.css';

const chartPalettes = {
  index: { up: '#b03a2e', down: '#1e8e5a', averages: { 5: '#b07c16', 10: '#5979a8', 20: '#9964a5' } },
  stock: { up: '#496f5c', down: '#9b4d43', averages: { 5: '#806127', 10: '#5979a8', 20: '#687a82' } },
};
const changeLabels = { d: '涨跌幅', w: '周涨跌幅', m: '月涨跌幅' };
const formatMonth = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric' });
const indexTick: TickMarkFormatter = (time, type) => {
  if (type === TickMarkType.Year) return '';
  if (type !== TickMarkType.Month) return null;
  if (typeof time === 'number') return formatMonth.format(new Date(time * 1000));
  return `${typeof time === 'string' ? Number(time.slice(5, 7)) : time.month}月`;
};

type IndexAxis = { height: number; selectionInset: number; labels: { year: string; left: number }[] };

type Props = {
  variant: keyof typeof chartPalettes;
  label: string;
  data: MarketSeries;
  period: MarketPeriod;
  visibleAverages: readonly AveragePeriod[];
  canLoadEarlier?: boolean;
  onReachHistory?: () => void;
};

export default function MarketChart({ variant, label, data, period, visibleAverages, canLoadEarlier = false, onReachHistory }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const update = useRef<((data: MarketSeries, period: MarketPeriod, averages: readonly AveragePeriod[], hasEarlier: boolean) => void) | null>(null);
  const reachHistory = useEffectEvent(() => onReachHistory?.());
  const [selectedTime, setSelectedTime] = useState<string>();
  const [indexAxis, setIndexAxis] = useState<IndexAxis>();

  useEffect(() => {
    const host = container.current!;
    const section = host.closest('section');
    const document = host.ownerDocument;
    const isIndex = variant === 'index';
    const palette = chartPalettes[variant];
    const crosshairLine = { color: 'rgba(201,162,39,.5)', labelBackgroundColor: '#c9a227' };
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#74695b', fontFamily: '"FINEX Round", sans-serif' },
      localization: { locale: 'zh-CN' },
      grid: { vertLines: { color: 'rgba(83,64,41,.06)' }, horzLines: { color: 'rgba(83,64,41,.06)' } },
      rightPriceScale: { borderColor: 'rgba(83,64,41,.16)' },
      timeScale: { borderColor: 'rgba(83,64,41,.16)', rightOffset: 0, ...(isIndex && { timeVisible: true, tickMarkFormatter: indexTick }) },
      ...(isIndex && { crosshair: { mode: CrosshairMode.Normal, vertLine: crosshairLine, horzLine: crosshairLine } }),
      handleScroll: { mouseWheel: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false },
    });
    const candles = chart.addCandlestickSeries({
      upColor: palette.up, downColor: palette.down, borderVisible: variant === 'index',
      borderUpColor: palette.up, borderDownColor: palette.down, wickUpColor: palette.up, wickDownColor: palette.down,
    });
    const volume = chart.addHistogramSeries({
      priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: isIndex ? 0.8 : 0.82, bottom: 0 } });
    const averages = AVERAGE_PERIODS.map((window) => ({
      window,
      line: chart.addLineSeries({
        color: palette.averages[window], lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: !isIndex,
      }),
    }));
    const scale = chart.timeScale();
    let previous: MarketSeries | undefined;
    let previousPeriod: MarketPeriod | undefined;
    let hasEarlier = false;
    let updating = false;
    let focused = false;
    let inGesture = false;
    let lastWheelTime = -Infinity;
    let wheelEnabled = false;
    let interacted = false;
    let yearBoundaries: ReturnType<typeof indexYearBoundaries> = [];
    let axisFrame = 0;

    function scheduleAxis() {
      if (!isIndex || axisFrame) return;
      axisFrame = requestAnimationFrame(() => {
        axisFrame = 0;
        const width = scale.width();
        const labels = yearBoundaries.flatMap(({ time, year }) => {
          const left = scale.timeToCoordinate(time);
          return left !== null && left >= 32 && left <= width - 32 ? [{ left, year }] : [];
        });
        setIndexAxis({ height: scale.height(), selectionInset: host.clientWidth - width + 12, labels });
      });
    }

    function selectIndexCandle(event: MouseEventParams) {
      if (event.time === undefined || event.logical === undefined) return;
      const row = previous?.indexCandles?.[event.logical];
      if (row) setSelectedTime(row.time);
    }

    const inChart = (target: EventTarget | null) => target instanceof Node && host.contains(target);
    const inControls = (target: EventTarget | null) => target instanceof Element
      && section?.contains(target) && Boolean(target.closest('[data-chart-control]'));

    function setWheel(enabled: boolean) {
      if (enabled === wheelEnabled) return;
      wheelEnabled = enabled;
      chart.applyOptions({ handleScroll: { mouseWheel: enabled }, handleScale: { mouseWheel: enabled } });
    }

    function focus(event: PointerEvent) {
      focused = Boolean(inChart(event.target) || inControls(event.target));
      if (focused) lastWheelTime = -Infinity;
      if (inChart(event.target)) interacted = true;
      setWheel(focused);
    }

    function focusControls(event: MouseEvent) {
      if (!inControls(event.target)) return;
      focused = true;
      lastWheelTime = -Infinity;
      setWheel(true);
    }

    function trackWheel(event: WheelEvent) {
      if (event.timeStamp - lastWheelTime > 200 || event.timeStamp < lastWheelTime) {
        inGesture = Boolean(inChart(event.target) || inControls(event.target));
      }
      lastWheelTime = event.timeStamp;
      setWheel(focused && inGesture);
    }

    function zoom(event: WheelEvent) {
      if (!wheelEnabled || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const range = scale.getVisibleLogicalRange();
      if (!range || !previous) return;
      interacted = true;
      if (!inControls(event.target) && (event.deltaY < 0 || (isIndex && !inChart(event.target)))) return;
      event.preventDefault();
      event.stopPropagation();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1;
      scale.setVisibleLogicalRange(zoomFromRight(range, event.deltaY * units, previous.candles.length, hasEarlier));
      if (event.deltaY > 0 && range.from <= 10) reachHistory();
    }

    function suppressPageWheel(event: WheelEvent) {
      if (!wheelEnabled) return;
      event.preventDefault();
      event.stopPropagation();
    }

    function boundRange(range: LogicalRange | null) {
      scheduleAxis();
      if (!range || !previous || updating) return;
      const bounded = constrainRange(range, previous.candles.length, hasEarlier);
      if (Math.abs(bounded.from - range.from) > 0.001 || Math.abs(bounded.to - range.to) > 0.001) {
        updating = true;
        scale.setVisibleLogicalRange(bounded);
        updating = false;
      }
      if (interacted && range.from <= 10) reachHistory();
    }

    update.current = (next, nextPeriod, visible, canFetchEarlier) => {
      averages.forEach(({ window, line }) => line.applyOptions({ visible: visible.includes(window) }));
      hasEarlier = canFetchEarlier;
      if (next === previous) return;
      const range = scale.getVisibleLogicalRange();
      const unchangedPeriod = previousPeriod === nextPeriod;
      const offset = previous ? next.candles.length - previous.candles.length : 0;
      previous = next;
      previousPeriod = nextPeriod;
      if (next.indexCandles) yearBoundaries = indexYearBoundaries(next.indexCandles);
      updating = true;
      candles.setData(next.candles);
      volume.setData(next.volume);
      averages.forEach(({ window, line }) => line.setData(next.averages[window]));
      if (unchangedPeriod && range && (isIndex || offset > 0)) {
        scale.setVisibleLogicalRange(constrainRange({ from: range.from + offset, to: range.to + offset }, next.candles.length, hasEarlier));
      } else {
        setSelectedTime(undefined);
        interacted = false;
        scale.fitContent();
      }
      updating = false;
      scheduleAxis();
    };

    scale.subscribeVisibleLogicalRangeChange(boundRange);
    document.addEventListener('pointerdown', focus);
    document.addEventListener('wheel', trackWheel, { passive: true, capture: true });
    section?.addEventListener('wheel', zoom, { passive: false, capture: true });
    if (isIndex) {
      chart.subscribeClick(selectIndexCandle);
      scale.subscribeSizeChange(scheduleAxis);
      section?.addEventListener('click', focusControls);
      host.addEventListener('wheel', suppressPageWheel, { passive: false });
    }
    return () => {
      update.current = null;
      document.removeEventListener('pointerdown', focus);
      document.removeEventListener('wheel', trackWheel, true);
      section?.removeEventListener('wheel', zoom, true);
      scale.unsubscribeVisibleLogicalRangeChange(boundRange);
      if (isIndex) {
        cancelAnimationFrame(axisFrame);
        chart.unsubscribeClick(selectIndexCandle);
        scale.unsubscribeSizeChange(scheduleAxis);
        section?.removeEventListener('click', focusControls);
        host.removeEventListener('wheel', suppressPageWheel);
      }
      chart.remove();
    };
  }, [variant]);

  useEffect(() => update.current?.(data, period, visibleAverages, canLoadEarlier), [variant, data, period, visibleAverages, canLoadEarlier]);

  const rows = data.indexCandles;
  const selectedIndex = rows?.findIndex((row) => row.time === selectedTime) ?? -1;
  const selected = rows?.[selectedIndex];
  const change = selected && indexChange(selected.close, rows?.[selectedIndex - 1]?.close);
  const selectionInset = indexAxis?.selectionInset ?? 12;
  return (
    <>
      <div ref={container} className={styles.chart} role="img" aria-label={label} />
      {indexAxis && (
        <div className={styles.yearAxis} style={{ height: indexAxis.height }} aria-hidden="true">
          {indexAxis.labels.map(({ year, left }) => <span key={year} style={{ left }}>{year}年</span>)}
        </div>
      )}
      {variant === 'index' && (
        <div className={styles.selection} role="status" hidden={!selected}
          style={{ right: selectionInset, maxWidth: `calc(100% - ${selectionInset + 12}px)` }}
          data-direction={change === undefined || change === 0 ? undefined : change > 0 ? 'up' : 'down'}>
          {selected && `${selected.time}${selected.endTime ? ` 至 ${selected.endTime}` : ''} ${changeLabels[period]}${change === undefined
            ? '暂缺' : ` ${change >= 0 ? '+' : ''}${change.toFixed(2)}%`}`}
        </div>
      )}
    </>
  );
}
