// Statistics → Mood: the last 30 days, and which habits go along with good
// days. Two averages per habit on the same 1–5 scale: filled = days it was
// done, ring = days it was due but not done.

import type { HabitMood } from '../../api/types'
import { parseISO } from '../../lib/date'
import { isWaitingForConnection } from '../../lib/offline'
import { FACES, average, lastDays, splitInsights } from './moods'
import { useMoodInsights, useMoods } from './queries'

const SPAN = 30
const at = (mood: number) => `${((mood - 1) / 4) * 100}%`
const fmt = (iso: string) => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export function MoodPanel({ today }: { today: string }) {
  const query = useMoods()
  const moods = query.data
  const { data: insights } = useMoodInsights()
  if (!moods) {
    if (query.isLoading) return <div className="h-24 animate-pulse rounded-xl" style={{ background: 'var(--surface)' }} />
    return (
      <p className="text-[0.8rem] text-muted">
        {isWaitingForConnection(query) ? 'You’re offline. Your moods load when you’re back online.' : 'Couldn’t load your moods.'}
      </p>
    )
  }

  const days = lastDays(moods, today, SPAN)
  const mean = average(days)
  const count = days.filter((d) => d.mood !== null).length

  return (
    <>
      {mean === null ? (
        <p className="text-[0.8rem] leading-relaxed text-muted">Tap a face on Today once a day. Your days show up here.</p>
      ) : (
        <div role="img" aria-label={`Mood over the last ${SPAN} days: ${mean.toFixed(1)} of 5 on average, from ${count} ${count === 1 ? 'day' : 'days'}`}>
          <div className="flex gap-2.5">
            <div className="flex h-24 flex-none flex-col justify-between text-[0.8rem] leading-none">
              {[...FACES].reverse().filter((f) => f.mood % 2 === 1).map((f) => (
                <span key={f.mood}>{f.face}</span>
              ))}
            </div>
            <div className="relative my-1.5 h-[5.25rem] min-w-0 flex-1">
              {[1, 3, 5].map((m) => (
                <span key={m} className="absolute inset-x-0 h-px" style={{ bottom: at(m), background: 'var(--line)' }} />
              ))}
              <div className="absolute inset-0 flex">
                {days.map((d) => (
                  <span key={d.date} className="relative flex-1" title={d.mood ? `${fmt(d.date)}: ${FACES[d.mood - 1].label}` : undefined}>
                    {d.mood !== null && (
                      <span
                        className="absolute left-1/2 h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full"
                        style={{ bottom: at(d.mood), background: 'var(--accent)', boxShadow: '0 0 0 2px var(--surface-2)' }}
                      />
                    )}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="nums mt-2 flex justify-between pl-7 text-[0.68rem] text-muted">
            <span>{fmt(days[0].date)}</span>
            <span>{mean.toFixed(1)} of 5 on average</span>
            <span>Today</span>
          </div>
        </div>
      )}

      {insights && <Insights {...insights} />}
    </>
  )
}

function Insights({ days, needed, habits }: { days: number; needed: number; habits: HabitMood[] }) {
  const line = 'mt-5 border-t pt-4'
  if (days < needed) {
    const left = needed - days
    return (
      <p className={`${line} text-[0.8rem] leading-relaxed text-muted`} style={{ borderColor: 'var(--line)' }}>
        {left} more {left === 1 ? 'day' : 'days'} with a mood, and you’ll see which habits go along with your good days.
      </p>
    )
  }
  const { better, worse, same } = splitInsights(habits)
  return (
    <div className={line} style={{ borderColor: 'var(--line)' }}>
      {better.length + worse.length === 0 ? (
        <p className="text-[0.8rem] leading-relaxed text-muted">No habit stands out yet: your mood is about the same with and without them.</p>
      ) : (
        <div aria-hidden className="mb-4 flex gap-4 text-[0.7rem] text-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: 'var(--ink)' }} /> done
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ boxShadow: 'inset 0 0 0 2px var(--ink-muted)' }} /> not done
          </span>
        </div>
      )}
      <Group title="Better days with" habits={better} />
      <Group title="Lower days with" habits={worse} />
      {same.length > 0 && better.length + worse.length > 0 && (
        <p className="mt-4 text-[0.75rem] leading-relaxed text-muted">No clear difference: {same.map((h) => h.name).join(', ')}.</p>
      )}
      <p className="mt-4 text-[0.68rem] leading-relaxed text-muted">This shows what goes together, not what causes what.</p>
    </div>
  )
}

function Group({ title, habits }: { title: string; habits: HabitMood[] }) {
  if (habits.length === 0) return null
  return (
    <div className="mt-4 first:mt-0">
      <h4 className="mb-2.5 text-[0.8rem] font-semibold text-ink">{title}</h4>
      <ul aria-label={title} className="flex flex-col gap-3.5">
        {habits.map((h) => (
          <li key={h.id}>
            <div className="flex items-baseline justify-between gap-3 text-[0.8rem]">
              <span className="min-w-0 truncate text-ink">
                <span aria-hidden>{h.icon} </span>
                {h.name}
              </span>
              <span className="nums flex-none text-muted">
                <b className="font-semibold text-ink">{h.done.toFixed(1)}</b>
                <span className="sr-only"> when done,</span> <span aria-hidden>/</span> {h.not_done.toFixed(1)}
                <span className="sr-only"> when not done</span>
              </span>
            </div>
            <Pair habit={h} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function Pair({ habit: h }: { habit: HabitMood }) {
  const [lo, hi] = [Math.min(h.done, h.not_done), Math.max(h.done, h.not_done)]
  const dot = 'absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full'
  return (
    <div aria-hidden className="relative mx-1.5 mt-2 h-3" title={`${h.done_days} days done, ${h.not_done_days} not`}>
      <span className="absolute inset-x-0 top-1/2 h-px" style={{ background: 'var(--line)' }} />
      <span
        className="absolute top-1/2 h-0.5 -translate-y-1/2"
        style={{ left: at(lo), width: `${((hi - lo) / 4) * 100}%`, background: `color-mix(in srgb, ${h.color} 55%, transparent)` }}
      />
      <span className={dot} style={{ left: at(h.not_done), background: 'var(--surface-2)', boxShadow: 'inset 0 0 0 2px var(--ink-muted)' }} />
      <span className={dot} style={{ left: at(h.done), background: h.color, boxShadow: '0 0 0 2px var(--surface-2)' }} />
    </div>
  )
}
