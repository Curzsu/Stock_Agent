import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { dimensionTitles } from '../reports/reportQueries';
import { PARTIAL_KEYS, type PartialResults } from './partialQuery';
import { agentSummary, type Agent, type AgentStatus, type ResearchStep } from './progress';
import type { useRetryAnalysis } from './useRetryAnalysis';
import styles from './ResearchGrid.module.css';

const StageMarkdown = lazy(() => import('../reports/ReportMarkdown').then(({ ReportMarkdown }) => ({ default: ReportMarkdown })));

const titles: Record<Agent, string> = {
  fundamental: '基本面', technical: '技术面', value: '估值', news: '新闻', summary: '综合研判',
};
const statusLabels: Record<AgentStatus, string> = {
  waiting: '等待中', running: '分析中', completed: '已完成', failed: '未完成',
};
const summaryLabels: Record<AgentStatus, string> = { ...statusLabels, waiting: '等待汇总', running: '汇总中' };
const completionTime = new Intl.DateTimeFormat('zh-CN', { timeStyle: 'medium', hourCycle: 'h23' });

function statusLabel({ agent, status }: ResearchStep, ended: boolean) {
  const labels = agent === 'summary' ? summaryLabels : statusLabels;
  return ended && status === 'waiting' ? '未完成' : labels[status];
}

function StatusBadge({ step, ended }: { step: ResearchStep; ended: boolean }) {
  const { status } = step;
  return (
    <span className={styles.badge}>
      {status === 'running' ? <span className={styles.signal} aria-hidden="true"><i /><i /><i /></span> : (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
          strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {status === 'completed' ? <path d="m2.5 8 3.5 3.5 7.5-7.5" /> : (
            <><circle cx="8" cy="8" r="6" /><path d={status === 'waiting' ? 'M8 4.5V8l2 1.5' : 'M8 5v3m0 2.5v.1'} /></>
          )}
        </svg>
      )}
      {statusLabel(step, ended)}
    </span>
  );
}

function ResearchIndex({ inputs, ended }: { inputs: ResearchStep[]; ended: boolean }) {
  return (
    <dl className={styles.index} aria-label="各项分析进度">
      {inputs.map((step) => {
        const { agent, status, completed_at: end } = step;
        const timestamp = end ? Date.parse(end) : NaN;
        return (
          <div key={agent}>
            <dt>{dimensionTitles[agent]}</dt>
            <dd data-status={status}>
              {status === 'completed' && end && Number.isFinite(timestamp)
                ? <><time dateTime={end}>{completionTime.format(timestamp)}</time> 完成</>
                : statusLabel(step, ended)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function waitingMessage(inputs: ResearchStep[]) {
  const pending = inputs.filter(({ status }) => status === 'waiting' || status === 'running');
  if (pending.length === inputs.length) return '四项分析结束后开始汇总。';
  if (!pending.length) return '各项分析已结束，准备汇总。';
  return `等待${pending.map(({ agent }) => titles[agent]).join('、')}分析结束后汇总。`;
}

function StageResult({ agent, source, onClose }: { agent: Agent; source: string; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <section ref={panel} className={styles.result} id={`result-${agent}`} aria-labelledby={`result-title-${agent}`}>
      <header>
        <h3 id={`result-title-${agent}`}>{dimensionTitles[agent]} · 阶段结果</h3>
        <button type="button" onClick={onClose}>收起结果</button>
      </header>
      <div className={styles.resultBody} tabIndex={0} data-scroll-region>
        <StageMarkdown source={source} preserveTitle />
      </div>
    </section>
  );
}

export function ResearchGrid({ steps, ended, partial, retry, reportPath }: {
  steps: ResearchStep[];
  ended: boolean;
  partial?: PartialResults;
  retry?: ReturnType<typeof useRetryAnalysis>;
  reportPath?: string;
}) {
  const [expanded, setExpanded] = useState<Agent>();
  const opener = useRef<HTMLButtonElement>(null);
  const inputs = steps.filter(({ agent }) => agent !== 'summary');
  const canSummarize = inputs.some(({ status }) => status === 'completed');

  return (
    <section className={styles.research} aria-label="研究协同台">
      {steps.map((step, index) => {
        const { agent, status, execution_time_ms: duration } = step;
        const synthesis = agent === 'summary';
        const fragment = !synthesis && status === 'completed' ? partial?.[PARTIAL_KEYS[agent]] : undefined;
        const message = synthesis && status === 'waiting' && !ended ? waitingMessage(inputs) : agentSummary(agent, step);
        const open = expanded === agent;
        return (
          <Fragment key={agent}>
            <article className={styles.card} data-agent={agent} data-status={status}>
              <header className={styles.meta}>
                <span className={styles.number} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <h2>{synthesis ? titles[agent] : `${titles[agent]}分析师`}</h2>
                {duration != null && <span className={styles.duration}>{Math.max(1, Math.round(duration / 1000))} 秒</span>}
                <StatusBadge step={step} ended={ended} />
              </header>
              <p className={styles.description} data-scroll-region>{message}</p>
              {synthesis && <ResearchIndex inputs={inputs} ended={ended} />}
              {fragment && (
                <button className={styles.partial} type="button" aria-expanded={open}
                  aria-controls={open ? `result-${agent}` : undefined}
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setExpanded(open ? undefined : agent);
                  }}>
                  {open ? '收起阶段结果' : '查看阶段结果'}
                </button>
              )}
              {status === 'failed' && retry && (!synthesis || canSummarize) && (
                <button className={styles.retry} type="button" onClick={() => { void retry.retry(agent); }} disabled={Boolean(retry.pending)}>
                  {retry.pending === agent ? '正在提交重试…' : `重试${dimensionTitles[agent]}`}
                </button>
              )}
              {synthesis && reportPath && <Link to={reportPath} className={styles.reportLink}>查看报告</Link>}
            </article>
            {open && fragment && (
              <Suspense fallback={<p className={styles.result} role="status">正在加载阶段结果…</p>}>
                <StageResult agent={agent} source={fragment} onClose={() => {
                  setExpanded(undefined);
                  opener.current?.focus();
                }} />
              </Suspense>
            )}
          </Fragment>
        );
      })}
    </section>
  );
}
