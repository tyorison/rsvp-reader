import { useMemo, useState, useEffect } from 'react'
import { getOrpPosition } from '../utils/textSplitter'
import { useSwipe } from '../hooks/useSwipe'

interface RSVPDisplayProps {
  chunk: string
  prevChunk?: string
  nextChunk?: string
  isPlaying: boolean
  fontSize: number
  onTap?: () => void
  onSwipeLeft?: () => void
  onSwipeRight?: () => void
}

export function RSVPDisplay({
  chunk,
  prevChunk,
  nextChunk,
  isPlaying,
  fontSize,
  onTap,
  onSwipeLeft,
  onSwipeRight,
}: RSVPDisplayProps) {
  const orp = useMemo(() => getOrpPosition(chunk), [chunk])
  const [showHint, setShowHint] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => setShowHint(false), 3000)
    return () => clearTimeout(timer)
  }, [])

  const { onTouchStart, onTouchEnd } = useSwipe({
    onTap,
    onSwipeLeft,
    onSwipeRight,
  })

  const before = chunk.slice(0, orp)
  const focus = chunk[orp] || ''
  const after = chunk.slice(orp + 1)

  return (
    <div
      className="rsvp-display-wrapper"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="rsvp-context-chunk rsvp-prev" style={{ fontSize: fontSize * 0.5 }}>
        {prevChunk || ' '}
      </div>

      <div className="rsvp-focus-area">
        <div className="rsvp-guide-line" />
        <div
          className={`rsvp-chunk ${isPlaying ? 'rsvp-playing' : ''}`}
          style={{ fontSize }}
        >
          <span className="rsvp-before">{before}</span>
          <span className="rsvp-orp">{focus}</span>
          <span className="rsvp-after">{after}</span>
        </div>
        <div className="rsvp-guide-line" />
      </div>

      <div className="rsvp-context-chunk rsvp-next" style={{ fontSize: fontSize * 0.5 }}>
        {nextChunk || ' '}
      </div>

      {showHint && onTap && (
        <div className="gesture-hint">
          <span>タップで再生</span>
          <span>→ スワイプで少し戻る</span>
        </div>
      )}
    </div>
  )
}
