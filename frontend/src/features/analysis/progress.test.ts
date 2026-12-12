import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { AGENTS, agentSummary, derivePhase, type AnalysisSnapshot } from './progress';

const legacy = createRequire(import.meta.url)('../../../workbench.js');

it('keeps the workbench order and phase decisions consistent with the current page', () => {
  expect(AGENTS).toEqual(legacy.AGENTS);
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
  for (const scenario of scenarios) {
    expect(derivePhase(scenario)).toBe(legacy.derivePhase(scenario));
  }
});

it('preserves the preview and error text, and describes the current work when both are absent', () => {
  for (const agent of AGENTS) {
    expect(agentSummary(agent, { status: 'running' })).toBe(agent === 'summary'
      ? '正在整理分析结果，撰写报告。'
      : legacy.agentSummaryForStatus(agent, { status: 'running' }));
    for (const detail of [
      { status: 'failed', error: '数据不可用' },
      { status: 'failed', summary: '已有摘要', error: '数据不可用' },
    ] as const) {
      expect(agentSummary(agent, detail)).toBe(legacy.agentSummaryForStatus(agent, detail));
    }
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
