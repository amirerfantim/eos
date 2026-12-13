// The habit page's milestones: the four medals and what's next.

import type { Habit } from '../../api/types'
import { badges, nextBadge, unitOf } from './milestones'
import { Medal } from './Medal'

export function BadgeRow({ habit: h }: { habit: Habit }) {
  const next = nextBadge(h)
  return (
    <section
      aria-label="Milestones"
      className="rounded-2xl border p-4"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
    >
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">Milestones</h3>
        {!h.archived_at && (
          <span className="nums text-[0.72rem] text-muted">
            {next ? `${next.left} ${unitOf(h.period, next.left)} to ${next.at}` : 'All earned'}
          </span>
        )}
      </div>
      <ul className="flex justify-between gap-2">
        {badges(h).map((b) => (
          <li key={b.at}>
            <Medal at={b.at} period={h.period} color={h.color} earned={b.earned} />
            <span className="sr-only">
              {b.at} {unitOf(h.period, b.at)}: {b.earned ? 'earned' : 'not yet'}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
