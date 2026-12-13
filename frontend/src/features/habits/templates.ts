// Ready-made habits offered when creating one. A template only fills the
// form — every field stays editable before saving.

import type { HabitCreate } from '../../api/types'

export interface Template extends Required<Omit<HabitCreate, 'unit' | 'challenge_until'>> {
  unit: string | null
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
const WEEKDAYS = [0, 1, 2, 3, 4]

export const TEMPLATES: Template[] = [
  { name: 'Drink water', icon: '💧', color: '#38bdf8', target: 8, period: 'day', unit: 'glasses', days: EVERY_DAY },
  { name: 'Read', icon: '📖', color: '#8b5cf6', target: 20, period: 'day', unit: 'pages', days: EVERY_DAY },
  { name: 'Walk', icon: '🚶', color: '#34d399', target: 30, period: 'day', unit: 'minutes', days: EVERY_DAY },
  { name: 'Meditate', icon: '🧘', color: '#a78bfa', target: 10, period: 'day', unit: 'minutes', days: EVERY_DAY },
  { name: 'Work out', icon: '💪', color: '#f97316', target: 3, period: 'week', unit: null, days: EVERY_DAY },
  { name: 'Run', icon: '🏃', color: '#fb7185', target: 2, period: 'week', unit: null, days: EVERY_DAY },
  { name: 'Journal', icon: '✍️', color: '#f59e0b', target: 1, period: 'day', unit: null, days: EVERY_DAY },
  { name: 'Learn a language', icon: '🧠', color: '#22d3ee', target: 15, period: 'day', unit: 'minutes', days: EVERY_DAY },
  { name: 'Eat vegetables', icon: '🥗', color: '#4ade80', target: 3, period: 'day', unit: 'servings', days: EVERY_DAY },
  { name: 'Sleep by 11 pm', icon: '💤', color: '#60a5fa', target: 1, period: 'day', unit: null, days: EVERY_DAY },
  { name: 'No phone in bed', icon: '🌙', color: '#f472b6', target: 1, period: 'day', unit: null, days: EVERY_DAY },
  { name: 'Deep work', icon: '🎯', color: '#facc15', target: 2, period: 'day', unit: 'hours', days: WEEKDAYS },
]
