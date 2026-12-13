import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MarketPanel } from '../market/MarketPanel';
import { AccountActions } from '../session/AccountActions';
import { AGENTS, agentDetails, derivePhase, hasRunningAgents, isTerminalStatus, type ResearchStep } from './progress';
import { ResearchGrid } from './ResearchGrid';
import { useAnalysisProgress } from './useAnalysisProgress';
import { useRetryAnalysis } from './useRetryAnalysis';
import styles from './WorkbenchPage.module.css';

const phaseLabels: Record<ReturnType<typeof derivePhase>, string> = {
  starting: '正在识别股票标的',
  running: '四位分析师正在并行研究',
  partial: '阶段研究结果正在陆续返回',
  summarizing: '正在生成综合研判',
  completed: '研究报告已完成',
  degraded: '报告已完成，部分维度待重试',
  error: '分析未完成',
  interrupted: '研究已中断',
};

function ElapsedTime({ start, end, idle = 0, stopped }: {
  start?: string | null; end?: string | null; idle?: number; stopped: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!start || stopped) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [start, stopped]);
  const elapsed = Math.max(0, (end ? Date.parse(end) : now) - (start ? Date.parse(start) : now) - idle);
  const seconds = Number.isFinite(elapsed) ? Math.floor(elapsed / 1000) : 0;
  const label = [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, '0')).join(':');
  return (
    <time className={styles.timer} dateTime={`PT${seconds}S`} aria-label={`研究耗时 ${label}`}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="10" cy="10" r="8" /><path d="M10 5v5l3.5 2" strokeLinecap="round" />
      </svg>
      {label}
    </time>
  );
}

function ProgressStrip({ steps }: { steps: ResearchStep[] }) {
  const completed = steps.filter(({ status }) => status === 'completed').length;
  return (
    <div className={styles.progress} role="progressbar" aria-label="研究进度"
      aria-valuenow={completed} aria-valuemin={0} aria-valuemax={steps.length}>
      <span>{completed} / {steps.length} 已完成</span>
      <div className={styles.track} aria-hidden="true">
        {steps.map(({ agent, status }) => <span key={agent} data-status={status} />)}
      </div>
    </div>
  );
}

export function WorkbenchPage({ id, submittedQuery }: { id: string; submittedQuery?: string }) {
  const { snapshot, partial, issue, refresh } = useAnalysisProgress(id, Boolean(submittedQuery));
  const retry = useRetryAnalysis(id, refresh);
  const navigate = useNavigate();
  const phase = derivePhase(snapshot);
  const reportReady = phase === 'completed' || phase === 'degraded';
  const reportPath = `/app/analysis/${encodeURIComponent(id)}/report`;
  useEffect(() => {
    if (reportReady && !retry.pending && (submittedQuery || retry.accepted)) {
      void navigate(reportPath, { replace: true });
    }
  }, [reportReady, retry.pending, submittedQuery, retry.accepted, navigate, reportPath]);
  const pollStopped = issue?.type === 'timeout' || (issue?.type === 'error' && issue.fatal);
  const ended = Boolean(snapshot && isTerminalStatus(snapshot));
  const stopped = pollStopped || ended;
  const canRetry = snapshot && (reportReady || phase === 'error') && !hasRunningAgents(snapshot);
  const label = snapshot?.company_name || submittedQuery;
  const pollMessage = issue?.type === 'timeout' ? '分析超时，请稍后重试。' : issue?.message;
  const activeSnapshot = snapshot ?? (!issue && submittedQuery ? {} : undefined);
  const steps = activeSnapshot && AGENTS.map((agent) => ({ agent, ...agentDetails(activeSnapshot, agent) }));
  return (
    <div className={styles.page} data-phase={pollStopped ? 'error' : activeSnapshot ? phase : undefined} data-stopped={stopped}>
      <header className={styles.topbar}>
        <Link to="/" className={styles.back} aria-label="返回首页" title="返回首页">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M17 10H3m6-6-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          FINEX
        </Link>
        <span className={styles.sectionName}>研究工作台</span>
        <span className={styles.taskId} title={`任务编号 ${id}`}>任务编号 {id}</span>
        <AccountActions />
      </header>

      <div className={styles.masthead}>
        <div className={styles.identity}>
          <h1>{label ? <>{!stopped && '正在研究 '}<span>{label}</span></> : '研究工作台'}</h1>
          {snapshot?.stock_code && snapshot.stock_code !== label && <span className={styles.symbol}>{snapshot.stock_code}</span>}
        </div>
        {!pollMessage && (
          <p className={styles.phase} role="status">
            {activeSnapshot ? snapshot?.current_task || phaseLabels[phase] : '正在读取任务状态…'}
          </p>
        )}
        {steps && (
          <div className={styles.stats}>
            <ElapsedTime key={snapshot?.start_time} start={snapshot?.start_time} end={snapshot?.end_time}
              idle={snapshot?.idle_ms} stopped={stopped} />
            <ProgressStrip steps={steps} />
          </div>
        )}
      </div>
      {pollMessage && <p className={styles.notice} role="alert">{pollMessage}</p>}
      {snapshot?.error && <p className={styles.notice} role="alert">{snapshot.error}</p>}
      {retry.error && <p className={styles.notice} role="alert">{retry.error}</p>}
      {steps && (
        <ResearchGrid steps={steps} ended={ended} partial={partial.data} retry={canRetry ? retry : undefined}
          reportPath={reportReady ? reportPath : undefined} />
      )}
      {partial.error && (
        <p className={styles.notice} role="status">
          {partial.error.message} <button type="button" onClick={() => { void partial.refetch(); }}>重新读取阶段结果</button>
        </p>
      )}
      <MarketPanel variant="stock" code={snapshot?.stock_code} />
    </div>
  );
}
