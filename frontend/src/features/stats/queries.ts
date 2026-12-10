// Statistics query. Its own key (not under ['habits'] — the habit hooks patch
// every list under that prefix optimistically, and this is an object, not a
// list). It's only on screen while the stats view is open, so it simply
// refetches each time the view opens.

import { useQuery } from '@tanstack/react-query'
import { api } from '../../api/client'

export const statsKey = ['stats'] as const

export function useStats(enabled: boolean) {
  return useQuery({
    queryKey: statsKey,
    queryFn: () => api.getStats(),
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  })
}
