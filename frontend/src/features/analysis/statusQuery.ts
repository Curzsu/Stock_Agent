import { requestJson } from '../../shared/api/getJson';
import type { components } from '../../shared/api/schema';
import { taskKey } from '../session/SessionContext';
import type { AnalysisSnapshot } from './progress';

export function analysisStatusKey(userId: string, id: string) {
  return [...taskKey(userId, id), 'status'] as const;
}

export async function getAnalysisStatus(id: string, signal: AbortSignal, sessionToken?: string): Promise<AnalysisSnapshot> {
  const snapshot = await requestJson<components['schemas']['AnalysisStatusResponse']>(`/api/status/${encodeURIComponent(id)}`, {
    signal, cache: 'no-store', headers: sessionToken ? { 'X-FINEX-Session': sessionToken } : undefined,
  });
  if (!snapshot?.status || !['pending', 'running', 'completed', 'degraded', 'error', 'interrupted'].includes(snapshot.status)) {
    throw new Error('任务状态格式无效');
  }
  return snapshot;
}
