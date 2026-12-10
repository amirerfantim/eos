// Preset palette + icons offered when creating/editing a habit.

export const PRESET_COLORS = [
  '#8b5cf6', '#38bdf8', '#34d399', '#fb7185', '#f59e0b',
  '#a78bfa', '#22d3ee', '#f472b6', '#4ade80', '#facc15',
  '#60a5fa', '#f97316',
]

export const PRESET_ICONS = [
  '💧', '📖', '🏃', '🧘', '🌙', '🥗', '💪', '🧠',
  '✍️', '🎯', '☀️', '🎧', '💤', '🧹', '💰', '🚿',
]

/** Human goal label, e.g. "8 glasses per day" / "3 × per week". */
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const WEEKDAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Human schedule: "every day", "weekdays", "weekends", or "Mon, Wed, Fri". */
export function formatSchedule(days: number[]): string {
  const set = [...new Set(days)].sort()
  const key = set.join('')
  if (key === '0123456') return 'every day'
  if (key === '01234') return 'weekdays'
  if (key === '56') return 'weekends'
  return set.map((d) => WEEKDAY_SHORT[d]).join(', ')
}

/** Whether a JS date (local) falls on one of the scheduled weekdays. */
export function isScheduledOn(days: number[], date: Date): boolean {
  return days.includes((date.getDay() + 6) % 7) // JS Sun=0 → Mon=0
}

export function formatGoal(target: number, period: 'day' | 'week', unit: string | null, days?: number[]): string {
  const noun = unit?.trim() || '×'
  const base = `${target} ${noun} per ${period}`
  return period === 'day' && days && days.length < 7 ? `${base} · ${formatSchedule(days)}` : base
}
