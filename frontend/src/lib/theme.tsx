// Theme provider. Dark is the default (Graphite Mono). The choice is persisted
// and reflected as data-theme on <html>, which the CSS tokens key off.

import { useEffect, useState, type ReactNode } from 'react'
import { ThemeContext, type Theme } from './themeContext'

const STORAGE_KEY = 'eos-theme'

// Storage can throw (blocked site data, some private modes) — never let that
// break the app; the theme just won't persist.
function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function initialTheme(): Theme {
  const saved = readSaved()
  if (saved === 'light' || saved === 'dark') return saved
  return 'dark' // default
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.style.colorScheme = theme
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      /* not persisted — fine */
    }
  }, [theme])

  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>
}
