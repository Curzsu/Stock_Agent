import { queryOptions } from '@tanstack/react-query';
import type { components } from '../../shared/api/schema';
import { privateJson, taskKey, type SessionScope } from '../session/SessionContext';
import { agentDetails, type AnalysisSnapshot } from './progress';

export const PARTIAL_KEYS = {
  fundamental: 'fundamental_analysis',
  technical: 'technical_analysis',
  value: 'value_analysis',
  news: 'news_analysis',
} as const;

type PartialAgent = keyof typeof PARTIAL_KEYS;
export type PartialResults = components['schemas']['AnalysisFragments'];

export function analysisPartialQuery(scope: SessionScope, id: string, snapshot?: AnalysisSnapshot) {
  const prefix = taskKey(scope.session.user_id, id);
  const completed = snapshot ? (Object.keys(PARTIAL_KEYS) as PartialAgent[])
    .filter((agent) => agentDetails(snapshot, agent).status === 'completed') : [];
  return queryOptions({
    queryKey: [...prefix, 'partial', ...completed],
    queryFn: async ({ signal }) => {
      const data = await privateJson<components['schemas']['AnalysisPartial']>(scope, `/api/analysis/${encodeURIComponent(id)}/partial`, { signal });
      return data.results;
    },
    enabled: completed.length > 0,
    staleTime: Infinity,
    retry: 1,
    placeholderData: (previous, query) => prefix.every((part, index) => query?.queryKey[index] === part) ? previous : undefined,
  });
}
