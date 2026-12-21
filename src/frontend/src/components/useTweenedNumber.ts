import { useEffect, useRef, useState } from 'react'

const easeOut = (t: number) => 1 - (1 - t) ** 3

/**
 * Counts smoothly up to a new value. Decreases (a new round resetting to 1.00x) snap immediately,
 * so the display never suggests a loss that did not happen. Always settles on the exact target.
 */
export function useTweenedNumber(target: number, durationMs: number, enabled = true): number {
  const [value, setValue] = useState(target)
  const shown = useRef(target)

  useEffect(() => {
    const from = shown.current
    if (!enabled || target <= from) {
      shown.current = target
      setValue(target)
      return
    }
    let frame = 0
    const start = performance.now()
    const tick = (time: number) => {
      const t = Math.min(1, (time - start) / durationMs)
      const next = t >= 1 ? target : Math.round(from + (target - from) * easeOut(t))
      shown.current = next
      setValue(next)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, durationMs, enabled])

  return value
}
