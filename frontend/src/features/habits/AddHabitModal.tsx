// Create/edit sheet. Centered dialog on desktop, bottom sheet on mobile.

import emojiData from '@emoji-mart/data'
import EmojiPicker from '@emoji-mart/react'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, Smile, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GoalPeriod, Habit, HabitCreate } from '../../api/types'
import { WheelPicker } from '../../components/WheelPicker'
import { overlay, sheet } from '../../lib/motion'
import { useScrollLock } from '../../lib/scrollLock'
import { useDialogFocus } from '../../lib/a11y'
import { ALL_DAYS, PRESET_COLORS, PRESET_ICONS, WEEKDAY_LONG, WEEKDAY_SHORT, formatGoal } from './constants'
import { addDays, isoDate, parseISO, todayISO } from '../../lib/date'
import { CHALLENGE_LENGTHS, MAX_CHALLENGE_DAYS, lastDay } from './challenge'
import { TEMPLATES, type Template } from './templates'

// Goal amounts offered on the wheel.
const TARGET_VALUES = Array.from({ length: 99 }, (_, i) => i + 1)

// Match the emoji-mart picker to the Graphite Mono dark surface. These CSS vars
// inherit into the picker's shadow DOM (custom properties pierce shadow roots).
const pickerVars = {
  '--rgb-background': '30 30 34',
  '--rgb-input': '11 11 13',
  '--rgb-color': '237 237 240',
  '--rgb-accent': '139 92 246',
} as React.CSSProperties

interface Props {
  open: boolean
  /** habit to edit, or null to create */
  editing: Habit | null
  onClose: () => void
  onSubmit: (data: HabitCreate) => void
}

export function AddHabitModal({ open, editing, onClose, onSubmit }: Props) {
  useScrollLock(open)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, open)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState(PRESET_ICONS[0])
  const [color, setColor] = useState(PRESET_COLORS[0])
  const [target, setTarget] = useState(1)
  const [period, setPeriod] = useState<GoalPeriod>('day')
  const [unit, setUnit] = useState('')
  const [days, setDays] = useState<number[]>(ALL_DAYS)
  // Last day of the challenge, or null for a habit with no end.
  const [until, setUntil] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  // The template last applied (its chip stays highlighted).
  const [template, setTemplate] = useState<string | null>(null)

  // Seed fields when opening.
  useEffect(() => {
    if (!open) return
    setName(editing?.name ?? '')
    setIcon(editing?.icon ?? PRESET_ICONS[0])
    setColor(editing?.color ?? PRESET_COLORS[0])
    setTarget(editing?.target ?? 1)
    setPeriod(editing?.period ?? 'day')
    setUnit(editing?.unit ?? '')
    setDays(editing?.days?.length ? editing.days : ALL_DAYS)
    setUntil(editing?.challenge?.end ?? null)
    setPickerOpen(false)
    setTemplate(null)
  }, [open, editing])

  const applyTemplate = (t: Template) => {
    setName(t.name)
    setIcon(t.icon)
    setColor(t.color)
    setTarget(t.target)
    setPeriod(t.period)
    setUnit(t.unit ?? '')
    setDays(t.days)
    setTemplate(t.name)
  }

  // Close on Escape.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const canSave = name.trim().length > 0
  // Toggle a weekday; the last scheduled day can't be removed.
  const toggleDay = (d: number) =>
    setDays((cur) => (cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : [...cur, d].sort()))
  const sameDays = (a: number[]) => a.length === days.length && a.every((d) => days.includes(d))

  // A running challenge keeps its first day; a new one starts today.
  const today = todayISO()
  const saved = editing?.challenge ?? null
  const running = saved && saved.end >= today
  const challengeStart = running ? saved.start : today
  const lengths = CHALLENGE_LENGTHS.map((n) => ({ n, end: lastDay(challengeStart, n) })).filter((l) => l.end >= today)
  const customEnd = until !== null && !lengths.some((l) => l.end === until)
  const fmtDay = (iso: string) => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

  const submit = () => {
    if (!canSave) return
    onSubmit({
      name: name.trim(),
      icon,
      color,
      target,
      period,
      unit: unit.trim() || null,
      days: period === 'day' ? days : ALL_DAYS,
      // Only when changed (the server drops it for a weekly goal).
      ...(period === 'day' && until !== (saved?.end ?? null) ? { challenge_until: until } : {}),
    })
  }

  // Guard against a missing container (can happen during HMR hot-swaps).
  if (typeof document === 'undefined' || !document.body) return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center"
          variants={overlay}
          initial="hidden"
          animate="show"
          exit="exit"
        >
          <div
            className="absolute inset-0"
            style={{ background: 'rgba(0,0,0,0.66)', backdropFilter: 'blur(4px)' }}
            onClick={onClose}
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={editing ? 'Edit habit' : 'New habit'}
            variants={sheet}
            className="relative max-h-[88vh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[28px] border p-6 outline-none sm:rounded-[28px]"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-xl tracking-tight">
                {editing ? 'Edit habit' : 'New habit'}
              </h2>
              <button
                aria-label="Close"
                onClick={onClose}
                className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-line/60"
              >
                <X size={18} />
              </button>
            </div>

            {/* templates (new habits only): one tap fills the form */}
            {!editing && (
              <div className="mb-5">
                <Label>Start from a template</Label>
                <div
                  role="group"
                  aria-label="Templates"
                  className="template-row -mx-6 flex gap-2 overflow-x-auto px-6 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
                >
                  {TEMPLATES.map((t) => {
                    const on = template === t.name
                    return (
                      <motion.button
                        key={t.name}
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        onClick={() => applyTemplate(t)}
                        aria-pressed={on}
                        title={formatGoal(t.target, t.period, t.unit, t.days)}
                        className="flex flex-none items-center gap-1.5 rounded-full border py-1.5 pl-2 pr-3 text-sm font-medium text-ink transition-colors"
                        style={{
                          borderColor: on ? t.color : 'var(--line)',
                          background: on ? `color-mix(in srgb, ${t.color} 16%, var(--surface))` : 'var(--surface-2)',
                        }}
                      >
                        <span className="text-base leading-none">{t.icon}</span>
                        {t.name}
                      </motion.button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* preview + name */}
            <div className="mb-5 flex items-center gap-3">
              <div
                className="grid h-12 w-12 flex-none place-items-center rounded-[14px] text-2xl"
                style={{
                  background: `color-mix(in srgb, ${color} 22%, var(--surface))`,
                  boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 34%, transparent)`,
                }}
              >
                {icon}
              </div>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                placeholder="Habit name"
                maxLength={100}
                className="flex-1 rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none focus:border-accent"
                style={{ borderColor: 'var(--line)' }}
              />
            </div>

            {/* icon picker — quick presets + full searchable picker */}
            <Label>Icon</Label>
            <div className="mb-2 grid grid-cols-8 gap-1.5">
              {PRESET_ICONS.map((ic) => (
                <button
                  key={ic}
                  onClick={() => setIcon(ic)}
                  className="grid aspect-square place-items-center rounded-lg text-xl transition-transform hover:scale-110"
                  style={{
                    background: icon === ic ? 'var(--surface-2)' : 'transparent',
                    boxShadow: icon === ic ? `inset 0 0 0 1.5px ${color}` : 'none',
                  }}
                >
                  {ic}
                </button>
              ))}
            </div>
            <button
              onClick={() => setPickerOpen((v) => !v)}
              className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2 text-sm text-muted transition-colors hover:text-ink"
              style={{ borderColor: 'var(--line)' }}
            >
              <Smile size={15} />
              {pickerOpen ? 'Close picker' : 'Browse all emojis…'}
            </button>
            <AnimatePresence initial={false}>
              {pickerOpen && (
                <motion.div
                  // Fade only — no height/size animation, so emoji-mart measures
                  // the real container width and lays out full-width (dynamicWidth).
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                  // Force the emoji-mart host element to fill the width; on its
                  // own it shrinks to content (~188px). dynamicWidth then lays
                  // out columns to match the real width.
                  className="mb-5 w-full [&_em-emoji-picker]:!w-full"
                  style={pickerVars}
                >
                  <EmojiPicker
                    data={emojiData}
                    onEmojiSelect={(e: { native: string }) => {
                      setIcon(e.native)
                      setPickerOpen(false)
                    }}
                    theme="dark"
                    previewPosition="none"
                    skinTonePosition="search"
                    navPosition="top"
                    dynamicWidth
                    maxFrequentRows={1}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* color picker — presets + any custom color */}
            <Label>Color</Label>
            <div className="mb-6 flex flex-wrap items-center gap-2">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  aria-label={`color ${c}`}
                  className="h-8 w-8 rounded-full transition-transform hover:scale-110"
                  style={{
                    background: c,
                    boxShadow:
                      color.toLowerCase() === c.toLowerCase()
                        ? `0 0 0 2px var(--surface), 0 0 0 4px ${c}`
                        : 'none',
                  }}
                />
              ))}
              {/* custom color — native wheel/hex; shows the picked color as its face */}
              <label
                className="relative grid h-8 w-8 cursor-pointer place-items-center rounded-full transition-transform hover:scale-110"
                title="Custom color"
                style={{
                  background: isCustom(color)
                    ? color
                    : 'conic-gradient(from 0deg, #fb7185, #f59e0b, #4ade80, #38bdf8, #a78bfa, #fb7185)',
                  boxShadow: isCustom(color)
                    ? `0 0 0 2px var(--surface), 0 0 0 4px ${color}`
                    : 'none',
                }}
              >
                <span className="text-[13px] font-bold leading-none text-white mix-blend-difference">
                  +
                </span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label="Custom color"
                />
              </label>
            </div>

            {/* goal — how many times, over which period, in what unit */}
            <Label>Goal</Label>
            <div
              className="mb-6 rounded-2xl border p-3"
              style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
            >
              <div className="flex items-stretch gap-3">
                <WheelPicker
                  values={TARGET_VALUES}
                  value={target}
                  onChange={setTarget}
                  ariaLabel="times per period"
                  className="flex-1"
                />
                {/* period toggle */}
                <div className="flex w-24 flex-none flex-col justify-center gap-2">
                  {(['day', 'week'] as GoalPeriod[]).map((p) => {
                    const active = period === p
                    return (
                      <button
                        key={p}
                        onClick={() => setPeriod(p)}
                        className="rounded-xl border py-2 text-sm font-medium capitalize transition-colors"
                        style={{
                          borderColor: active ? color : 'var(--line)',
                          background: active
                            ? `color-mix(in srgb, ${color} 20%, var(--surface))`
                            : 'transparent',
                          color: active ? 'var(--ink)' : 'var(--ink-muted)',
                        }}
                      >
                        per {p}
                      </button>
                    )
                  })}
                </div>
              </div>
              {/* custom unit */}
              <div className="mt-3 flex items-center gap-3">
                <span className="nums text-[0.66rem] uppercase tracking-[0.16em] text-muted">
                  Unit
                </span>
                <input
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="times"
                  maxLength={24}
                  className="flex-1 rounded-lg border bg-transparent px-3 py-2 text-sm outline-none focus:border-accent"
                  style={{ borderColor: 'var(--line)' }}
                />
              </div>
              {/* weekday schedule — daily goals only; other days are rest days */}
              <AnimatePresence initial={false}>
                {period === 'day' && (
                  <motion.div
                    key="days"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="nums text-[0.66rem] uppercase tracking-[0.16em] text-muted">Days</span>
                      <div className="flex gap-1.5">
                        {([['Every day', ALL_DAYS], ['Weekdays', [0, 1, 2, 3, 4]]] as const).map(([label, preset]) => (
                          <button
                            key={label}
                            type="button"
                            onClick={() => setDays([...preset])}
                            aria-pressed={sameDays([...preset])}
                            className="rounded-full px-2.5 py-1 text-[0.7rem] font-medium transition-colors"
                            style={{
                              color: sameDays([...preset]) ? 'var(--ink)' : 'var(--ink-muted)',
                              background: sameDays([...preset]) ? `color-mix(in srgb, ${color} 18%, var(--surface))` : 'transparent',
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-7 gap-1.5" role="group" aria-label="Scheduled days">
                      {WEEKDAY_SHORT.map((label, d) => {
                        const on = days.includes(d)
                        return (
                          <motion.button
                            key={label}
                            type="button"
                            whileTap={{ scale: 0.9 }}
                            onClick={() => toggleDay(d)}
                            aria-pressed={on}
                            className="nums h-9 rounded-xl border text-[0.72rem] font-semibold transition-colors"
                            style={{
                              borderColor: on ? color : 'var(--line)',
                              background: on ? `color-mix(in srgb, ${color} 22%, var(--surface))` : 'transparent',
                              color: on ? 'var(--ink)' : 'var(--ink-muted)',
                            }}
                          >
                            {/* "Mo" to the eye, "Monday" to screen readers */}
                            <span aria-hidden>{label.slice(0, 2)}</span>
                            <span className="sr-only">{WEEKDAY_LONG[d]}</span>
                          </motion.button>
                        )
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              {/* live summary */}
              <div className="mt-3 text-center text-sm text-muted">
                <span style={{ color }}>{icon}</span> {formatGoal(target, period, unit.trim() || null, days)}
              </div>
            </div>

            {/* challenge — an optional finish line, daily goals only */}
            <AnimatePresence initial={false}>
              {period === 'day' && (
                <motion.div
                  key="challenge"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                  className="overflow-hidden"
                >
                  <Label>Challenge</Label>
                  <div role="group" aria-label="Challenge" className="flex flex-wrap gap-2">
                    <Chip on={until === null} color={color} onClick={() => setUntil(null)}>
                      No end
                    </Chip>
                    {lengths.map((l) => (
                      <Chip key={l.n} on={until === l.end} color={color} onClick={() => setUntil(l.end)}>
                        {l.n} days
                      </Chip>
                    ))}
                    <label className="relative flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold text-ink" style={chipStyle(customEnd, color)}>
                      <CalendarDays size={13} style={{ color }} aria-hidden />
                      {customEnd ? `Until ${fmtDay(until!)}` : 'Until a date…'}
                      {/* native picker over the chip: the phone's own date wheel */}
                      <input
                        type="date"
                        value={until ?? ''}
                        min={today}
                        max={isoDate(addDays(parseISO(today), MAX_CHALLENGE_DAYS - 1))}
                        onChange={(e) => e.target.value && setUntil(e.target.value)}
                        aria-label="Challenge until"
                        className="absolute inset-0 cursor-pointer opacity-0"
                      />
                    </label>
                  </div>
                  <p className="mb-6 mt-2 text-[0.78rem] text-muted">
                    {until === null
                      ? 'Want a finish line? Pick how long.'
                      : until < today
                        ? `Ended ${fmtDay(until)}. Pick a length to start a new one.`
                        : running
                          ? `Started ${fmtDay(challengeStart)}, last day ${fmtDay(until)}.`
                          : `Starts today, last day ${fmtDay(until)}.`}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            <button
              onClick={submit}
              disabled={!canSave}
              className="accent-gradient w-full rounded-full py-3 font-semibold disabled:opacity-40"
              style={{ color: 'var(--btn-ink)' }}
            >
              {editing ? 'Save changes' : 'Create habit'}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** True when the color isn't one of the presets (i.e. a custom-picked hex). */
function isCustom(color: string): boolean {
  return !PRESET_COLORS.some((c) => c.toLowerCase() === color.toLowerCase())
}

const chipStyle = (on: boolean, color: string): React.CSSProperties => ({
  borderColor: on ? color : 'var(--line)',
  background: on ? `color-mix(in srgb, ${color} 18%, var(--surface))` : 'transparent',
})

function Chip({ on, color, onClick, children }: { on: boolean; color: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      aria-pressed={on}
      className="rounded-full border px-3 py-1.5 text-xs font-semibold text-ink transition-colors"
      style={chipStyle(on, color)}
    >
      {children}
    </motion.button>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="nums mb-2 text-[0.66rem] uppercase tracking-[0.16em] text-muted">{children}</div>
  )
}
