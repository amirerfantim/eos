// Keyboard focus for dialogs (sheets/modals): move focus in on open, keep Tab
// inside, and hand it back to whatever had it (the button that opened it) on
// close. Pair with role="dialog" + aria-modal on the container.

import { useEffect, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest('[aria-hidden="true"], [inert]') && el.getClientRects().length > 0,
  )
}

export function useDialogFocus(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    const root = ref.current
    if (!active || !root) return
    const opener = document.activeElement as HTMLElement | null
    // Focus the dialog itself (not its first button), so a screen reader
    // starts at the title and nothing is triggered by a stray Enter.
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1')
    root.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = focusables(root)
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === root)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      // Give focus back, if the opener is still on the page.
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [ref, active])
}
