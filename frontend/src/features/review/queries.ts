import { useQuery } from '@tanstack/react-query'
import { api } from '../../api/client'

/** One finished week; `start` is its Monday (undefined = the last one). Always
 *  refetched on open: backfilling a past day changes an old week. */
export function useWeekReview(start?: string) {
  return useQuery({
    queryKey: ['review', start ?? 'latest'] as const,
    queryFn: () => api.getWeekReview(start),
    staleTime: 0,
    refetchOnMount: 'always',
  })
}
