import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { components } from '../../shared/api/schema';
import { useScrollReveal } from '../../shared/ui/useScrollReveal';
import { historyKey, privateJson, usePrivateSession } from '../session/SessionContext';
import styles from './HistoryPanel.module.css';

type HistoryItem = components['schemas']['HistoryItem'];

const labels = {
  pending: '等待中', running: '分析中', completed: '已完成', degraded: '部分完成', error: '出错', interrupted: '已中断',
};

function HistoryCard({ item, delay }: { item: HistoryItem; delay?: number }) {
  const report = item.status === 'completed' || item.status === 'degraded';
  const path = `/app/analysis/${encodeURIComponent(item.analysis_id)}${report ? '/report' : ''}`;
  return (
    <li className={styles.card} style={delay === undefined ? undefined : { animationDelay: `${delay}ms` }}>
      <Link to={path} data-status={item.status}>
        <div className={styles.cardHeading}>
          <div>
            <h3>{item.company_name || '未知标的'}</h3>
            <span className={styles.code}>{item.stock_code || '—'}{item.api_profile && ` · 配置 ${item.api_profile}`}</span>
          </div>
          <span className={styles.status}>{item.status ? labels[item.status] : '待查询'}</span>
        </div>
        <p className={styles.date}>{item.analysis_date?.slice(0, 10) || '—'}</p>
      </Link>
    </li>
  );
}

export function HistoryPanel({ standalone = false, reveal = false }: { standalone?: boolean; reveal?: boolean }) {
  const scope = usePrivateSession();
  const history = useQuery({
    queryKey: historyKey(scope.session.user_id),
    queryFn: async ({ signal }) => {
      const data = await privateJson<components['schemas']['AnalysisHistory']>(scope, '/api/history', { signal });
      return Array.isArray(data?.history) ? data.history.slice().reverse() : [];
    },
    retry: false,
  });
  const items = history.data;
  const [heading, setHeading] = useState<HTMLElement | null>(null);
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const [controls, setControls] = useState({ previous: false, next: false });
  useScrollReveal(heading, reveal && !standalone);
  useScrollReveal(grid, reveal && !standalone, .85);

  useEffect(() => {
    const list = grid;
    if (!list || standalone) return;
    const update = () => setControls({
      previous: list.scrollLeft > 1,
      next: list.scrollLeft + list.clientWidth < list.scrollWidth - 1,
    });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener('scroll', update, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener('scroll', update); };
  }, [grid, items, standalone]);

  function scroll(direction: number) {
    const list = grid;
    const card = list?.firstElementChild;
    if (!list || !card) return;
    const gap = Number.parseFloat(getComputedStyle(list).columnGap) || 0;
    list.scrollBy({
      left: direction * (card.getBoundingClientRect().width + gap),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  const Heading = standalone ? 'h1' : 'h2';
  return (
    <section className={styles.section} aria-label="历史报告">
      <div className={styles.container}>
        <header ref={setHeading} className={styles.header}>
          <Heading>历史报告</Heading>
          <div className={styles.controls}>
            {items && <span>{items.length} 份报告</span>}
            {standalone ? <Link to="/">返回首页</Link> : (
              <>
                <Link to="/app/history">查看全部</Link>
                {Boolean(items?.length) && (
                  <>
                    <button type="button" aria-label="上一份报告" disabled={!controls.previous} onClick={() => scroll(-1)}>‹</button>
                    <button type="button" aria-label="下一份报告" disabled={!controls.next} onClick={() => scroll(1)}>›</button>
                  </>
                )}
              </>
            )}
          </div>
        </header>
        {history.error ? <p role="alert">{history.error.message} <button type="button" onClick={() => { void history.refetch(); }}>重新加载历史</button></p>
          : !items ? <p role="status">正在读取历史…</p>
            : items.length ? (
              <ul ref={setGrid} className={standalone ? styles.list : styles.carousel}>
                {items.map((item, index) => <HistoryCard key={item.analysis_id} item={item} delay={reveal && !standalone ? index * 80 : undefined} />)}
              </ul>
            )
              : <p className={styles.empty}>暂无分析记录</p>}
      </div>
    </section>
  );
}
