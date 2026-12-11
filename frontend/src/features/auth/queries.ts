// Who is signed in. `me` is the account, `null` when signed out, and
// `undefined` until first known. It's saved with the rest of the cache, so the
// app still opens offline; any 401 from the API flips it to null (sign-in
// screen) without losing writes that are waiting (see lib/offline).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api, SIGNED_OUT_EVENT } from '../../api/client'
import type { Account } from '../../api/types'
import { persister, SIGNED_IN_EVENT } from '../../lib/offline'

export const authKeys = { me: ['auth', 'me'] as const }

export function useMe() {
  return useQuery({
    queryKey: authKeys.me,
    queryFn: api.me,
    staleTime: 0, // re-check the session each time the app opens
    retry: 1,
  })
}

/** Any 401 from the API → show the sign-in screen. */
export function useSignedOutListener() {
  const qc = useQueryClient()
  useEffect(() => {
    const onSignedOut = () => qc.setQueryData<Account | null>(authKeys.me, null)
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut)
  }, [qc])
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) => api.login(email, password),
    onSuccess: async (account) => {
      qc.setQueryData(authKeys.me, account)
      // Writes held back by the expired session go out now.
      window.dispatchEvent(new CustomEvent(SIGNED_IN_EVENT))
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.logout,
    onSuccess: async () => {
      // Show the sign-in screen first (that unmounts every screen using the
      // data), then remove the data: nothing of this account stays on the
      // device. (Clearing *all* queries would drop `me` under its observer.)
      qc.setQueryData<Account | null>(authKeys.me, null)
      qc.getMutationCache().clear()
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })
      await persister.removeClient()
    },
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: ({ current, next }: { current: string; next: string }) => api.changePassword(current, next),
  })
}
