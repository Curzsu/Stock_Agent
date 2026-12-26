import { expect, it } from 'vitest';
import { AGENTS, agentSummary, derivePhase, type AnalysisSnapshot } from './progress';

it('keeps the workbench order and phase decisions consistent', () => {
  expect(AGENTS).toEqual(['fundamental', 'technical', 'value', 'news', 'summary']);
  const scenarios: AnalysisSnapshot[] = [
    {},
    { status: 'running' },
    { status: 'running', progress: { fundamental: 'completed' } },
    { status: 'running', progress: { summary: 'running' } },
    { status: 'completed' },
    { status: 'degraded' },
    { status: 'degraded', agent_details: { value: { status: 'running' } } },
    { status: 'error' },
  ];
  expect(scenarios.map(derivePhase)).toEqual([
    'starting', 'running', 'partial', 'summarizing', 'completed', 'degraded', 'running', 'error',
  ]);
});

it('preserves the preview and error text, and describes the current work when both are absent', () => {
  const runningText = {
    fundamental: '正在核对财务质量、盈利能力与经营韧性。',
    technical: '正在核对价格趋势、成交动能与关键压力区。',
    value: '正在计算历史估值分位，并与行业水平进行比较。',
    news: '正在检索公开信息、重要事件与潜在风险信号。',
    summary: '正在整理分析结果，撰写报告。',
  };
  for (const agent of AGENTS) {
    expect(agentSummary(agent, { status: 'running' })).toBe(runningText[agent]);
    expect(agentSummary(agent, { status: 'failed', error: '数据不可用' })).toBe('数据不可用');
    expect(agentSummary(agent, { status: 'failed', summary: '已有摘要', error: '数据不可用' })).toBe('已有摘要');
  }
});

it('introduces each specialty while the analysts are waiting', () => {
  expect(new Set(AGENTS.map((agent) => agentSummary(agent))).size).toBe(AGENTS.length);
});

it('uses individual statuses when the progress map is missing or stale', () => {
  expect(derivePhase({ status: 'running', agent_details: { value: { status: 'completed' } } })).toBe('partial');
  expect(derivePhase({
    status: 'running', progress: { summary: 'waiting' }, agent_details: { summary: { status: 'running' } },
  })).toBe('summarizing');
});

it('does not describe completed or failed work as waiting when no preview is available', () => {
  expect(agentSummary('technical', { status: 'completed' })).toBe('本项分析已完成。');
  expect(agentSummary('summary', { status: 'completed' })).toContain('可查看完整报告');
  expect(agentSummary('news', { status: 'failed' })).toContain('未能完成');
  expect(agentSummary('summary', { status: 'failed' })).toContain('未能生成');
});
