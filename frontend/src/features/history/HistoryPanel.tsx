import { type InfiniteData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { HttpError } from '../../shared/api/getJson';
import type { components } from '../../shared/api/schema';
import { useScrollReveal } from '../../shared/ui/useScrollReveal';
import { historyKey, privateJson, taskKey, usePrivateSession } from '../session/SessionContext';
import styles from './HistoryPanel.module.css';

type HistoryItem = components['schemas']['HistoryItem'];
type HistoryPage = components['schemas']['AnalysisHistory'];

const labels = {
  pending: '等待中', running: '分析中', completed: '已完成', degraded: '部分完成', error: '出错', interrupted: '已中断',
};

function HistoryCard({ item, delay, onDelete }: { item: HistoryItem; delay?: number; onDelete: () => void }) {
  const report = item.status === 'completed' || item.status === 'degraded';
  const path = `/app/analysis/${encodeURIComponent(item.analysis_id)}${report ? '/report' : ''}`;
  const name = item.company_name || '未知标的';
  return (
    <li className={styles.card} style={delay === undefined ? undefined : { animationDelay: `${delay}ms` }}>
      <Link to={path} data-status={item.status}>
        <div className={styles.cardHeading}>
          <div>
            <h3>{name}</h3>
            <span className={styles.code}>{item.stock_code || '—'}{item.api_profile && ` · 配置 ${item.api_profile}`}</span>
          </div>
          <span className={styles.status}>{item.status ? labels[item.status] : '待查询'}</span>
        </div>
        <p className={styles.date}>{item.analysis_date?.slice(0, 10) || '—'}</p>
      </Link>
      {item.status !== 'pending' && item.status !== 'running' && (
        <button type="button" className={styles.deleteButton} aria-haspopup="dialog" aria-label={`删除${name}报告`} onClick={onDelete}>
          删除
        </button>
      )}
    </li>
  );
}

export function HistoryPanel({ standalone = false, reveal = false }: { standalone?: boolean; reveal?: boolean }) {
  const scope = usePrivateSession();
  const userId = scope.session.user_id;
  const client = useQueryClient();
  const queryKey = historyKey(userId);
  const history = useInfiniteQuery({
    queryKey: [...queryKey, standalone ? 'all' : 'recent'],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => {
      const query = pageParam ? `?before=${encodeURIComponent(pageParam)}` : '';
      return privateJson<HistoryPage>(scope, `/api/history${query}`, { signal });
    },
    getNextPageParam: (page) => page.next_cursor,
    select: (data) => data.pages.flatMap((page) => page.history.slice().reverse()),
    retry: false,
  });
  const items = history.data;
  const [heading, setHeading] = useState<HTMLElement | null>(null);
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const [controls, setControls] = useState({ previous: false, next: false });
  const [selected, setSelected] = useState<HistoryItem>();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const deletion = useMutation({
    mutationFn: async (id: string) => {
      try {
        await privateJson<components['schemas']['AnalysisDeleted']>(scope, `/api/history/${encodeURIComponent(id)}`, {
          method: 'DELETE', signal: AbortSignal.timeout(15000),
        });
      } catch (error) {
        if (!(error instanceof HttpError && error.status === 404)) throw error;
      }
    },
    onSuccess: async (_, id) => {
      await client.cancelQueries({ queryKey });
      if (scope.signal.aborted) return;
      client.setQueriesData<InfiniteData<HistoryPage>>({ queryKey }, (previous) => previous && ({
        ...previous,
        pages: previous.pages.map((page) => ({
          ...page, history: page.history.filter((item) => item.analysis_id !== id),
        })),
      }));
      client.removeQueries({ queryKey: taskKey(userId, id) });
      void client.invalidateQueries({ queryKey });
      dialog.current?.close();
      heading?.querySelector('a')?.focus({ preventScroll: true });
    },
  });
  useEffect(() => {
    const element = dialog.current;
    if (selected && element && !element.open) element.showModal();
  }, [selected]);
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
          <div className={styles.titleGroup}>
            <Heading>历史报告</Heading>
            {items && <span className={styles.count}>{history.hasNextPage && (standalone ? '已加载 ' : '最近 ')}{items.length} 份报告</span>}
          </div>
          <div className={styles.controls}>
            {standalone ? <Link className={styles.historyLink} to="/">返回首页</Link> : (
              <>
                <Link className={styles.historyLink} to="/app/history">查看全部</Link>
                {items?.length && (controls.previous || controls.next) ? (
                  <div className={styles.pager} role="group" aria-label="翻动历史报告">
                    <button type="button" aria-label="上一份报告" disabled={!controls.previous} onClick={() => scroll(-1)} />
                    <button type="button" aria-label="下一份报告" disabled={!controls.next} onClick={() => scroll(1)} />
                  </div>
                ) : null}
              </>
            )}
          </div>
        </header>
        {history.error && !history.isFetchNextPageError && <p role="alert">{history.error.message} <button type="button" onClick={() => { void history.refetch(); }}>重新加载历史</button></p>}
        {!items ? !history.error && <p role="status">正在读取历史…</p>
            : items.length ? (
              <ul ref={setGrid} className={standalone ? styles.list : styles.carousel}>
                {items.map((item, index) => (
                  <HistoryCard key={item.analysis_id} item={item} delay={reveal && !standalone ? index * 80 : undefined}
                    onDelete={() => { deletion.reset(); setSelected(item); }} />
                ))}
              </ul>
            )
              : <p className={styles.empty}>暂无分析记录</p>}
        {standalone && history.hasNextPage && (
          <div className={styles.loadMore}>
            {history.isFetchNextPageError && <p role="alert">{history.error.message}</p>}
            <button type="button" className={styles.historyLink} disabled={history.isFetching}
              onClick={() => { void history.fetchNextPage(); }}>
              {history.isFetchingNextPage ? '正在加载…' : '加载更早的报告'}
            </button>
          </div>
        )}
        {selected && (
          <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} aria-describedby={descriptionId} data-scroll-region
            onClose={() => setSelected(undefined)} onCancel={(event) => { if (deletion.isPending) event.preventDefault(); }}>
            <h2 id={titleId}>删除报告</h2>
            <p id={descriptionId}>
              确认删除「{selected.company_name || '未知标的'}」{selected.stock_code && `（${selected.stock_code}）`}的报告？
              {selected.analysis_date && <span className={styles.dialogDate}>分析日期 {selected.analysis_date.slice(0, 10)}</span>}
              删除后无法恢复。
            </p>
            {deletion.error && <p role="alert" className={styles.deleteError}>{deletion.error.message}</p>}
            <div className={styles.dialogActions}>
              <button type="button" disabled={deletion.isPending} onClick={() => dialog.current?.close()}>取消</button>
              <button type="button" className={styles.confirmDelete} disabled={deletion.isPending}
                onClick={() => deletion.mutate(selected.analysis_id)}>{deletion.isPending ? '正在删除…' : '确认删除'}</button>
            </div>
          </dialog>
        )}
      </div>
    </section>
  );
}
