// One milestone medal: a ring in the habit's colour with the number inside.
// Not earned yet = a quiet dashed ring. Decorative; callers say it in words.

import type { GoalPeriod } from '../../api/types'
import { unitOf } from './milestones'

interface Props {
  at: number
  period: GoalPeriod
  color: string
  earned: boolean
  size?: number
}

export function Medal({ at, period, color, earned, size = 56 }: Props) {
  return (
    <span
      aria-hidden
      className="nums grid flex-none place-items-center rounded-full"
      style={{
        width: size,
        height: size,
        ...(earned
          ? {
              background: `radial-gradient(circle at 32% 26%, color-mix(in srgb, ${color} 42%, var(--surface)), color-mix(in srgb, ${color} 16%, var(--surface)) 72%)`,
              boxShadow: `inset 0 0 0 ${size > 70 ? 3 : 2}px ${color}, 0 8px 20px -10px ${color}`,
            }
          : { border: '1.5px dashed color-mix(in srgb, var(--ink-muted) 55%, transparent)' }),
      }}
    >
      <span className="flex flex-col items-center leading-none">
        <span className={`font-semibold ${earned ? 'text-ink' : 'text-muted'}`} style={{ fontSize: size * 0.32 }}>
          {at}
        </span>
        <span className={earned ? 'text-ink' : 'text-muted'} style={{ fontSize: Math.max(9.5, size * 0.13), marginTop: size * 0.05 }}>
          {unitOf(period, at)}
        </span>
      </span>
    </span>
  )
}
