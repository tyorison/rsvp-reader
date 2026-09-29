import { useRef, useCallback } from 'react'

interface SwipeHandlers {
  onTap?: () => void
  onSwipeLeft?: () => void
  onSwipeRight?: () => void
}

const SWIPE_THRESHOLD = 40
const TAP_THRESHOLD = 10
const TAP_MAX_DURATION = 250

export function useSwipe({ onTap, onSwipeLeft, onSwipeRight }: SwipeHandlers) {
  const startX = useRef(0)
  const startY = useRef(0)
  const startTime = useRef(0)

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    startX.current = e.touches[0].clientX
    startY.current = e.touches[0].clientY
    startTime.current = Date.now()
  }, [])

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    const dx = e.changedTouches[0].clientX - startX.current
    const dy = e.changedTouches[0].clientY - startY.current
    const dt = Date.now() - startTime.current
    const dist = Math.sqrt(dx * dx + dy * dy)

    if (dist < TAP_THRESHOLD && dt < TAP_MAX_DURATION) {
      onTap?.()
      return
    }

    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > SWIPE_THRESHOLD) {
      if (dx < 0) onSwipeLeft?.()
      else onSwipeRight?.()
    }
  }, [onTap, onSwipeLeft, onSwipeRight])

  return { onTouchStart, onTouchEnd }
}
