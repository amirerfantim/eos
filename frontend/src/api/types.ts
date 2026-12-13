// Shared API types. Mirror the backend schemas (see docs/api.md). The full
// OpenAPI-generated types live in ./generated.ts; these are the hand-picked
// shapes the UI works with directly.

/** The signed-in account (Eos has exactly one). */
export interface Account {
  email: string
}

/** Days a habit is paused (holiday, sick week), inclusive. */
export interface Pause {
  start: string
  end: string
}

/** A stretch of days with a finish line, tallied as of the listed day. */
export interface Challenge {
  start: string
  end: string // inclusive
  met: number // days done so far
  due: number // days that counted so far
}

export type GoalPeriod = 'day' | 'week'

export interface Habit {
  id: string
  name: string
  color: string
  icon: string
  order: number
  created_at: string
  /** Set when archived: hidden from that day on, history kept. */
  archived_at: string | null
  /** Goal: do it `target` times per `period`. `unit` labels the count. */
  target: number
  period: GoalPeriod
  unit: string | null
  /** Scheduled weekdays for a daily goal (0 = Mon … 6 = Sun); others are rest days. */
  days: number[]
  /** false on a daily goal's rest day (for the day the list was fetched for) */
  scheduled_today: boolean
  /** the day is inside a pause (like a rest day: doesn't count) */
  paused_today: boolean
  /** last day of that pause */
  paused_until: string | null
  /** every pause, oldest first (inclusive days) */
  pauses: Pause[]
  done_today: boolean // current period's target met
  count_today: number // progress within the current period
  current_streak: number
  best_streak: number
  /** absent in lists saved by an older version of the app */
  challenge?: Challenge | null
}

export interface HabitCreate {
  name: string
  color: string
  icon: string
  target: number
  period: GoalPeriod
  unit: string | null
  days?: number[]
  /** Last day of a challenge from today; null ends it; absent = no change. */
  challenge_until?: string | null
}

export interface HabitUpdate {
  name?: string
  color?: string
  icon?: string
  target?: number
  period?: GoalPeriod
  unit?: string | null
  order?: number
  days?: number[]
  /** Moves the habit's start date ('YYYY-MM-DD'); maps onto `created_at`. */
  started_on?: string
  /** The challenge's last day; null ends it and the habit goes on. */
  challenge_until?: string | null
}

export interface AppSettings {
  timezone: string
}

/** Per-day completion tally for the date-timeline rings. */
export interface DaySummary {
  date: string // 'YYYY-MM-DD'
  done: number // habits that met their goal that day
  total: number // active habit count
  progress: number // summed partial credit, 0..total (ring = progress / total)
}

/** Progress logged on one day (days without progress are omitted). */
export interface DayCount {
  date: string // 'YYYY-MM-DD'
  count: number
}

// ---- statistics (GET /stats) — rates are 0..1, or null when there's no data

export interface PeriodRate {
  start: string // week's Monday or month's 1st
  rate: number | null
}

export interface WeekdayRate {
  weekday: number // 0 = Monday … 6 = Sunday
  rate: number | null
  days: number
}

export interface RateSeries {
  rate_30d: number | null
  rate_all: number | null
  weekly: PeriodRate[]
  monthly: PeriodRate[]
  weekdays: WeekdayRate[] | null // null for a weekly-goal habit
}

export interface HabitStats extends RateSeries {
  id: string
  name: string
  icon: string
  color: string
  target: number
  period: GoalPeriod
  unit: string | null
  archived_at: string | null
  started_on: string
  total_count: number
  met: number
  current_streak: number
  best_streak: number
  best_month: { month: string; met: number } | null
}

export interface StatsOverview {
  today: string
  overall: RateSeries
  year: { date: string; rate: number | null }[]
  habits: HabitStats[]
}

/** A short note on one habit's day. */
export interface DayNote {
  date: string // 'YYYY-MM-DD'
  text: string
}

/** How a day felt, 1 (awful) to 5 (great). */
export interface DayMood {
  date: string
  mood: number
}

/** Average mood on days a habit was done, and on days it was due but not. */
export interface HabitMood {
  id: string
  name: string
  icon: string
  color: string
  done: number
  not_done: number
  done_days: number
  not_done_days: number
}

/** GET /mood/insights — `habits` is empty until `days` reaches `needed`. */
export interface MoodInsights {
  days: number
  needed: number
  habits: HabitMood[]
}

/** Result of importing a backup. */
export interface ImportResult {
  imported: number
  skipped: string[] // names already present (same name + start day)
  completions: number
  notes: number
  moods: number // days that had none yet
}

/** One habit in a weekly review. `rate` is null when it was off all week. */
export interface ReviewHabit {
  id: string
  name: string
  icon: string
  color: string
  target: number
  period: 'day' | 'week'
  unit: string | null
  rate: number | null
  /** days met / days due (weekly goal: 0 or 1 out of 1) */
  met: number
  due: number
  /** days (or weeks) in a row on that Sunday night */
  streak: number
  days: { date: string; count: number; due: boolean }[]
}

/** GET /review/week — one finished week, Monday to Sunday. */
export interface WeekReview {
  start: string
  end: string
  /** first and last weeks that can be reviewed (Mondays) */
  earliest: string
  latest: string
  rate: number | null
  previous_rate: number | null
  days: { date: string; rate: number | null }[]
  habits: ReviewHabit[]
  notes: { habit_id: string; date: string; text: string }[]
}
