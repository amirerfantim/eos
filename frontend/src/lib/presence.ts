// Helpers for sheets that animate out via framer-motion's AnimatePresence.
//
// If a sheet's content changes *while it animates out* (e.g. its data finishes
// loading just after the user closed it), framer can fail to finish the exit
// and never unmount it: an invisible, full-screen overlay that keeps the page
// scroll-locked and swallows taps. So a closing sheet freezes its content, and
// stops taking pointer input the moment it starts closing.

import { useIsPresent } from 'framer-motion'
import { useRef } from 'react'

/** `value` while the component is present; its last value once it's exiting. */
export function useFrozenWhileExiting<T>(value: T): T {
  const present = useIsPresent()
  const last = useRef(value)
  if (present) last.current = value
  return last.current
}

/** Inline style for an exiting overlay: let taps fall through it. */
export function useExitingPointerStyle(): React.CSSProperties {
  return useIsPresent() ? {} : { pointerEvents: 'none' }
}
