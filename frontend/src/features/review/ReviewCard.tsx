// On Today, once a week: "your week in review is ready". It goes away when
// opened or dismissed and comes back when the next week is over. Which week was
// seen is only a convenience, so it lives on this device.

import { AnimatePresence, motion } from 'framer-motion'
import { CalendarCheck, ChevronRight, X } from 'lucide-react'
import { useState } from 'react'
import type { Habit } from '../../api/types'
import { hadHabits, lastWeek } from './week'

const KEY = 'eos-review-seen'
const read = () => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function ReviewCard({ habits, today, onOpen }: { habits: Habit[]; today: string; onOpen: () => void }) {
  const week = lastWeek(today)
  const [seen, setSeen] = useState(read)
  const markSeen = () => {
    setSeen(week)
    try {
      localStorage.setItem(KEY, week)
    } catch {
      /* it just shows again next time */
    }
  }

  return (
    <AnimatePresence initial={false}>
      {seen !== week && hadHabits(habits, week) && (
        <motion.div
          key={week}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
          className="overflow-hidden"
        >
          <div
            className="mb-3 flex items-center rounded-[20px] border"
            style={{ background: 'color-mix(in srgb, var(--accent) 6%, var(--surface))', borderColor: 'color-mix(in srgb, var(--accent) 35%, var(--line))' }}
          >
            <button
              type="button"
              onClick={() => {
                markSeen()
                onOpen()
              }}
              className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left"
            >
              <CalendarCheck size={18} className="flex-none text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">Last week in review</span>
                <span className="block truncate text-[0.75rem] text-muted">See how it went</span>
              </span>
              <ChevronRight size={16} className="flex-none text-muted" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Dismiss review"
              onClick={markSeen}
              className="mx-1.5 grid h-9 w-9 flex-none place-items-center rounded-full text-muted hover:bg-line/60"
            >
              <X size={15} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
