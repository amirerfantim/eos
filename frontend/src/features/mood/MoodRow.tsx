// "How's today?" — five faces, one tap. Follows the day being viewed, so a
// past day can be filled in. Tapping the chosen face again clears it.

import { motion } from 'framer-motion'
import { FACES } from './moods'
import { useMoods, useSetMood } from './queries'

export function MoodRow({ date, isToday }: { date: string; isToday: boolean }) {
  const { data = [] } = useMoods()
  const set = useSetMood()
  const current = data.find((m) => m.date === date)?.mood ?? null
  const title = isToday ? 'How’s today?' : 'How was it?'

  return (
    <section
      aria-label="Mood"
      className="mb-3 flex items-center justify-between gap-2 rounded-[20px] border py-1.5 pl-4 pr-2"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
    >
      <span className="min-w-0 text-sm leading-tight text-muted">{title}</span>
      <div role="group" aria-label={title} className="flex flex-none">
        {FACES.map((f) => {
          const on = current === f.mood
          return (
            <motion.button
              key={f.mood}
              type="button"
              whileTap={{ scale: 0.85 }}
              onClick={() => {
                navigator.vibrate?.(8)
                set.mutate({ date, mood: on ? null : f.mood })
              }}
              aria-pressed={on}
              aria-label={f.label}
              title={f.label}
              className="relative grid h-11 w-11 place-items-center rounded-full max-[380px]:w-10"
            >
              {on && (
                <motion.span
                  aria-hidden
                  className="absolute h-10 w-10 rounded-full"
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 24 }}
                  style={{ background: 'color-mix(in srgb, var(--accent) 24%, var(--surface))', boxShadow: 'inset 0 0 0 1.5px var(--accent)' }}
                />
              )}
              <motion.span
                aria-hidden
                className="relative text-[1.35rem] leading-none"
                initial={false}
                animate={{ scale: on ? 1.12 : 1, opacity: current === null || on ? 1 : 0.4 }}
                transition={{ type: 'spring', stiffness: 420, damping: 22 }}
              >
                {f.face}
              </motion.span>
            </motion.button>
          )
        })}
      </div>
    </section>
  )
}
