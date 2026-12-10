// Page scroll lock for sheets/modals. While any overlay is open the page behind
// it must not move: a swipe that reaches the end of a sheet would otherwise
// "chain" into the page and scroll it underneath (overlays also set
// overscroll-behavior: contain). Counted, so stacked sheets (archive → habit
// history) only unlock when the last one closes.

import { useEffect } from 'react'

let locks = 0

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    if (locks++ === 0) root.style.overflow = 'hidden'
    return () => {
      if (--locks === 0) root.style.overflow = ''
    }
  }, [active])
}
