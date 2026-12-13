import { motion } from 'framer-motion'
import { Flag, RotateCcw } from 'lucide-react'

/** What now? The two ways on from a finished challenge. */
export function ChallengeActions({ color, onKeep, onFinish }: { color: string; onKeep: () => void; onFinish: () => void }) {
  const base = 'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-ink'
  return (
    <div className="flex gap-2">
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={onKeep}
        className={base}
        style={{ background: `color-mix(in srgb, ${color} 20%, var(--surface))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 40%, transparent)` }}
      >
        <RotateCcw size={14} aria-hidden /> Keep going
      </motion.button>
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={onFinish}
        title="Move it to the archive; its history stays"
        className={base}
        style={{ background: 'var(--surface)', boxShadow: 'inset 0 0 0 1px var(--line)' }}
      >
        <Flag size={14} aria-hidden /> Finish
      </motion.button>
    </div>
  )
}
