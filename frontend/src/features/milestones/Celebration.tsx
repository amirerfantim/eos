// "7 days in a row!" — a small party over the page. It never blocks: taps fall
// through everywhere but the card itself, it takes no focus, and it leaves by
// itself. Screen readers hear it through the live region.

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { unitOf } from './milestones'
import { Medal } from './Medal'
import type { Party } from './useCelebration'

const SHOW_MS = 6000

// Fixed spread (no randomness), so every party looks composed.
const CONFETTI = Array.from({ length: 34 }, (_, i) => {
  const angle = (i / 34) * Math.PI * 2 + (i % 3) * 0.2
  const reach = 110 + ((i * 47) % 90)
  return {
    x: Math.cos(angle) * reach,
    y: Math.sin(angle) * reach * 0.7 - 50,
    fall: 150 + ((i * 31) % 120),
    turn: ((i * 83) % 540) - 270,
    round: i % 3 === 0,
    tone: i % 4,
    delay: (i % 6) * 0.02,
  }
})

export function Celebration({ party, onClose }: { party: Party | null; onClose: () => void }) {
  const calm = useReducedMotion()
  useEffect(() => {
    if (!party) return
    const timer = setTimeout(onClose, SHOW_MS)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
    }
  }, [party, onClose])

  const color = party?.habit.color ?? ''
  const tones = [color, `color-mix(in srgb, ${color} 55%, white)`, 'var(--accent)', '#fbbf24']

  return createPortal(
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[16vh] z-[70] flex justify-center px-5">
      <AnimatePresence>
        {party && (
          <motion.div
            key={`${party.habit.id}-${party.kind}-${party.at}`}
            data-testid="celebration"
            initial={{ opacity: 0, scale: 0.8, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -12, transition: { duration: 0.2 } }}
            transition={{ type: 'spring', stiffness: 360, damping: 22 }}
            className="relative w-full max-w-[19rem]"
          >
            {!calm && (
              <div aria-hidden className="absolute left-1/2 top-16">
                {CONFETTI.map((c, i) => (
                  <motion.span
                    key={i}
                    className="absolute block"
                    style={{ width: c.round ? 7 : 6, height: c.round ? 7 : 11, borderRadius: c.round ? 99 : 2, background: tones[c.tone] }}
                    initial={{ x: 0, y: 0, opacity: 0, rotate: 0 }}
                    animate={{ x: [0, c.x, c.x * 1.12], y: [0, c.y, c.y + c.fall], opacity: [1, 1, 0], rotate: c.turn }}
                    transition={{ duration: 1.9, times: [0, 0.35, 1], ease: ['easeOut', 'easeIn'], delay: 0.1 + c.delay }}
                  />
                ))}
              </div>
            )}
            <div
              className="pointer-events-auto relative flex flex-col items-center overflow-hidden rounded-[28px] border px-6 pb-6 pt-7 text-center"
              style={{
                background: `radial-gradient(120% 80% at 50% 0%, color-mix(in srgb, ${color} 22%, var(--surface)), var(--surface) 70%)`,
                borderColor: `color-mix(in srgb, ${color} 45%, var(--line))`,
                boxShadow: `0 30px 70px -24px ${color}, var(--shadow)`,
              }}
            >
              <motion.div
                initial={{ scale: 0.4, rotate: -14 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 320, damping: 13, delay: 0.08 }}
              >
                <Medal at={party.at} period={party.habit.period} color={color} earned size={84} />
              </motion.div>
              <p className="mt-4 font-display text-2xl leading-tight tracking-tight text-ink">
                {party.kind === 'challenge'
                  ? 'You reached the finish'
                  : `${party.at} ${unitOf(party.habit.period, party.at)} in a row`}
              </p>
              <p className="mt-1.5 max-w-full truncate text-sm text-muted">
                <span aria-hidden>{party.habit.icon} </span>
                {party.habit.name}
              </p>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="absolute right-2.5 top-2.5 grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-line/60"
              >
                <X size={16} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  )
}
