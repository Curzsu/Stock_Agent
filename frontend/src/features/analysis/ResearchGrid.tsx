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

function StatusBadge({ step, ended }: { step: ResearchStep; ended: boolean }) {
  const { agent, status } = step;
  const labels = agent === 'summary' ? summaryLabels : statusLabels;
  const label = ended && status === 'waiting' ? '未完成' : labels[status];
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
      {label}
    </span>
  );
}

// The four inputs mirror the order and positions of the analyst cards.
function SynthesisMap({ inputs }: { inputs: ResearchStep[] }) {
  return (
    <svg viewBox="-172 -98 344 196" className={styles.map} aria-hidden="true" fill="none">
      <g stroke="currentColor">
        <circle r="93" opacity=".09" />
        <circle r="73" opacity=".15" />
        <circle className={styles.dial} r="54" opacity=".45" strokeDasharray="1 6.07" strokeWidth="4" />
      </g>
      {inputs.map(({ agent, status }, index) => {
        const x = index % 2 ? 1 : -1;
        const y = index < 2 ? -1 : 1;
        return (
          <g key={agent} data-status={status}>
            <text x={112 * x} y={60 * y} textAnchor={x < 0 ? 'end' : 'start'} dy=".36em">{titles[agent]}</text>
            <g transform={`scale(${x} ${y})`}>
              <path d="M94 60 H80 Q68 60 57 49 L28 23" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="96" cy="60" r="9" fill="currentColor" opacity=".15" />
              <circle cx="96" cy="60" r="4" fill="currentColor" />
            </g>
          </g>
        );
      })}
      <circle r="40" fill="#203f38" stroke="currentColor" strokeOpacity=".5" />
      <circle r="33" fill="currentColor" fillOpacity=".08" stroke="currentColor" />
      <text textAnchor="middle" dy=".35em" className={styles.monogram}>FX</text>
    </svg>
  );
}

function waitingMessage(inputs: ResearchStep[]) {
  const pending = inputs.filter(({ status }) => status === 'waiting' || status === 'running');
  if (pending.length === inputs.length) return '四路分析结束后，将交叉核对结果，生成综合研判。';
  if (!pending.length) return '各项分析已结束，等待汇总现有结果。';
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
              {synthesis && <SynthesisMap inputs={inputs} />}
              <p className={styles.description} data-scroll-region>{message}</p>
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
              {status === 'failed' && retry && (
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
