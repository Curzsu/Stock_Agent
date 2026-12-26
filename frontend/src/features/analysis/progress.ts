import type { components } from '../../shared/api/schema';

export const AGENTS = ['fundamental', 'technical', 'value', 'news', 'summary'] as const;
export type Agent = typeof AGENTS[number];
type StatusResponse = components['schemas']['AnalysisStatusResponse'];
export type AgentStatus = components['schemas']['AgentDetail']['status'];
type AgentDetail = Partial<components['schemas']['AgentDetail']>;
export const TASK_STATUS_LABELS: Record<StatusResponse['status'], string> = {
  pending: '等待中', running: '分析中', completed: '已完成', degraded: '部分完成', error: '出错', interrupted: '已中断',
};
export type ResearchStep = { agent: Agent } & ReturnType<typeof agentDetails>;
export type AnalysisSnapshot = Partial<Omit<StatusResponse, 'progress' | 'agent_details'>> & {
  progress?: Partial<Record<Agent, AgentStatus>>;
  agent_details?: Partial<Record<Agent, AgentDetail>>;
};

const runningSummaries: Record<Agent, string> = {
  fundamental: '正在核对财务质量、盈利能力与经营韧性。',
  technical: '正在核对价格趋势、成交动能与关键压力区。',
  value: '正在计算历史估值分位，并与行业水平进行比较。',
  news: '正在检索公开信息、重要事件与潜在风险信号。',
  summary: '正在整理分析结果，撰写报告。',
};

const specialties: Record<Agent, string> = {
  fundamental: '财务质量 · 盈利能力 · 经营韧性',
  technical: '价格趋势 · 成交动能 · 关键区间',
  value: '历史分位 · 行业对照 · 安全边际',
  news: '公司公告 · 事件追踪 · 风险信号',
  summary: '暂无研判摘要。',
};

export function hasRunningAgents({ progress, agent_details }: AnalysisSnapshot) {
  return AGENTS.some((agent) =>
    progress?.[agent] === 'running' || agent_details?.[agent]?.status === 'running',
  );
}

export function derivePhase(snapshot: AnalysisSnapshot = {}) {
  const { status } = snapshot;
  const running = hasRunningAgents(snapshot);
  if (status === 'completed' && !running) return 'completed';
  if (status === 'degraded' && !running) return 'degraded';
  if (status === 'error') return 'error';
  if (status === 'interrupted') return 'interrupted';
  if (agentDetails(snapshot, 'summary').status === 'running') return 'summarizing';
  if (running && (status === 'completed' || status === 'degraded')) return 'running';
  if (AGENTS.some((agent) => agentDetails(snapshot, agent).status === 'completed')) return 'partial';
  return status === 'running' || running ? 'running' : 'starting';
}

export function agentSummary(agent: Agent, detail: AgentDetail = {}) {
  if (detail.summary) return detail.summary;
  if (detail.status === 'failed') return detail.error || (agent === 'summary' ? '未能生成综合研判。' : '本次分析未能完成。');
  if (detail.status === 'completed') return agent === 'summary' ? '综合研判已生成，可查看完整报告。' : '本项分析已完成。';
  if (detail.status === 'running') return runningSummaries[agent];
  return specialties[agent];
}

export function agentDetails(snapshot: AnalysisSnapshot, agent: Agent) {
  const detail = snapshot.agent_details?.[agent];
  const status = detail?.status;
  return { ...detail, status: status && status !== 'waiting' ? status : snapshot.progress?.[agent] ?? 'waiting' };
}

export function isTerminalStatus(snapshot: AnalysisSnapshot) {
  return ['completed', 'degraded', 'error', 'interrupted'].includes(derivePhase(snapshot));
}
