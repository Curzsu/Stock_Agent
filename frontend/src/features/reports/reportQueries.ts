import { queryOptions } from '@tanstack/react-query';
import { HttpError } from '../../shared/api/getJson';
import type { components } from '../../shared/api/schema';
import type { Agent } from '../analysis/progress';
import { fetchPrivate, privateJson, taskKey, type SessionScope } from '../session/SessionContext';

export type ReportResult = components['schemas']['AnalysisReport'];

export const reportKey = (userId: string, id: string) => [...taskKey(userId, id), 'result'] as const;
export const pdfKey = (userId: string, id: string) => [...taskKey(userId, id), 'pdf'] as const;
export const pdfUrl = (id: string) => `/api/report-pdf/${encodeURIComponent(id)}`;

export const dimensionTitles: Record<Agent, string> = {
  fundamental: '基本面分析', technical: '技术面分析', value: '估值分析', news: '新闻分析', summary: '综合研判',
};

export function reportQuery(scope: SessionScope, id: string) {
  return queryOptions({
    queryKey: reportKey(scope.session.user_id, id),
    queryFn: async ({ signal }) => {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
      const result = await privateJson<ReportResult | null>(scope, `/api/result/${encodeURIComponent(id)}`, { signal: deadline });
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('报告响应格式无效');
      return result;
    },
    retry: (failures, error) => failures < 2 && (!(error instanceof HttpError) || error.status >= 500),
  });
}

type PdfStatus = 'ready' | 'pending' | 'failed' | 'unavailable';

async function fetchPdfStatus(scope: SessionScope, id: string, signal: AbortSignal): Promise<PdfStatus> {
  const response = await fetchPrivate(scope, pdfUrl(id), { signal, headers: { Range: 'bytes=0-0' } });
  if (response.ok) {
    await response.body?.cancel();
    return response.headers.get('Content-Type')?.includes('application/pdf') ? 'ready' : 'unavailable';
  }
  const payload = await response.json().catch(() => null);
  if (response.status === 404 && payload?.detail?.status === 'pending') return 'pending';
  return payload?.detail?.status === 'failed' ? 'failed' : 'unavailable';
}

export function pdfStatusQuery(scope: SessionScope, id: string) {
  return queryOptions({
    queryKey: pdfKey(scope.session.user_id, id),
    queryFn: ({ signal }) => fetchPdfStatus(scope, id, AbortSignal.any([signal, AbortSignal.timeout(15000)])),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (query) => query.state.data === 'pending' && query.state.status !== 'error' ? 3000 : false,
  });
}
