import { MotionConfig } from 'framer-motion'
import { Ambient } from './components/Ambient'
import { OfflineBanner } from './components/OfflineBanner'
import { TodayView } from './features/dashboard/TodayView'
import { useSyncTimezone } from './features/settings/useSyncTimezone'

export default function App() {
  useSyncTimezone()
  return (
    // Respect the OS "reduce motion" setting for every framer animation
    // (transforms are skipped; opacity/colour still fade).
    <MotionConfig reducedMotion="user">
      <Ambient />
      <OfflineBanner />
      <TodayView />
    </MotionConfig>
  )
}
