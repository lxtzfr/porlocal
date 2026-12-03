import { createContext, useContext, useRef, useState, type ReactNode } from 'react'

/** A service of a checkout, or a whole checkout (a "used by", a process started by hand). */
export interface Target {
  workspace: string
  service?: string
}

/** The `data-target` of a row: what `useFlash` scrolls to. */
export const targetKey = (t: Target) => `${t.workspace}|${t.service ?? ''}`

const Ctx = createContext<{ target: Target | null; set: (t: Target | null) => void }>({ target: null, set: () => {} })

// Page-wide: a link can point at a checkout of another card.
export function HighlightProvider({ children }: { children: ReactNode }) {
  const [target, set] = useState<Target | null>(null)
  return <Ctx.Provider value={{ target, set }}>{children}</Ctx.Provider>
}

/** Props that make an element highlight `target` while hovered. */
export function useHighlighter(target: Target) {
  const { set } = useContext(Ctx)
  return { onMouseEnter: () => set(target), onMouseLeave: () => set(null) }
}

/** Scrolls to a row and highlights it for a moment (an issue clicked). */
export function useFlash() {
  const { set } = useContext(Ctx)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  return (t: Target) => {
    document.querySelector(`[data-target="${CSS.escape(targetKey(t))}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    set(t)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => set(null), 1800)
  }
}

export function useIsHighlighted(workspace: string, service?: string): boolean {
  const { target } = useContext(Ctx)
  return !!target && target.workspace === workspace && target.service === service
}
