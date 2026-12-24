import { useEffect } from 'react'

interface ControlsProps {
  isPlaying: boolean
  currentIndex: number
  totalChunks: number
  wpm: number
  onToggle: () => void
  onRestart: () => void
  onPrev: () => void
  onNext: () => void
  onRewind: () => void
  remainingMs: number
  onSeek: (index: number) => void
  onWpmChange: (wpm: number) => void
  disabled?: boolean
}

const WPM_PRESETS = [
  { label: '遅', value: 150 },
  { label: '普通', value: 300 },
  { label: '速', value: 500 },
  { label: '超速', value: 800 },
]

export function Controls({
  isPlaying,
  currentIndex,
  totalChunks,
  wpm,
  onToggle,
  onRestart,
  onPrev,
  onNext,
  onRewind,
  remainingMs,
  onSeek,
  onWpmChange,
  disabled = false,
}: ControlsProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      switch (e.key) {
        case ' ':
          e.preventDefault()
          if (!disabled) onToggle()
          break
        case 'ArrowLeft':
          e.preventDefault()
          if (!disabled) (e.shiftKey ? onRewind : onPrev)()
          break
        case 'ArrowUp':
          e.preventDefault()
          onWpmChange(Math.min(1200, wpm + 20))
          break
        case 'ArrowDown':
          e.preventDefault()
          onWpmChange(Math.max(60, wpm - 20))
          break
        case 'ArrowRight':
          e.preventDefault()
          if (!disabled) onNext()
          break
        case 'r':
        case 'R':
          if (!disabled) onRestart()
          break
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [disabled, onToggle, onPrev, onNext, onRestart, onRewind, onWpmChange, wpm])

  const progress = totalChunks > 0 ? (currentIndex / (totalChunks - 1)) * 100 : 0
  // 句読点の間まで含めた実時間の見積もり（App側で計算）
  const secRemaining = Math.ceil(remainingMs / 1000)
  const minStr = Math.floor(secRemaining / 60).toString().padStart(2, '0')
  const secStr = (secRemaining % 60).toString().padStart(2, '0')

  const activePreset = WPM_PRESETS.find(p => p.value === wpm)?.value ?? null

  return (
    <div className="controls-wrapper">
      {/* Progress */}
      <div className="progress-area">
        <div
          className="progress-bar"
          onPointerDown={e => {
            if (disabled) return
            const el = e.currentTarget
            const move = (ev: PointerEvent) => {
              const rect = el.getBoundingClientRect()
              const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width))
              onSeek(Math.round(ratio * (totalChunks - 1)))
            }
            const up = () => {
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', up)
            }
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', up)
            move(e.nativeEvent)
          }}
        >
          <div className="progress-fill" style={{ width: `${progress}%` }} />
          <div className="progress-thumb" style={{ left: `${progress}%` }} />
        </div>
        <div className="progress-info">
          <span className="chunk-counter">
            {totalChunks > 0 ? `${currentIndex + 1} / ${totalChunks}` : '0 / 0'}
          </span>
          <span className="time-remaining">
            {totalChunks > 0 ? `残り ${minStr}:${secStr}` : '--:--'}
          </span>
        </div>
      </div>

      {/* Main buttons */}
      <div className="buttons-row">
        <button className="ctrl-btn" onClick={onRestart} disabled={disabled} title="最初から">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 .49-4.5" />
          </svg>
        </button>

        <button className="ctrl-btn" onClick={onRewind} disabled={disabled} title="少し戻る（前の文の頭へ）">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="11 19 2 12 11 5 11 19" />
            <polygon points="22 19 13 12 22 5 22 19" />
          </svg>
        </button>

        <button className="ctrl-btn" onClick={onPrev} disabled={disabled} title="前へ">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="19 20 9 12 19 4 19 20" />
            <line x1="5" y1="19" x2="5" y2="5" />
          </svg>
        </button>

        <button
          className={`ctrl-btn play-btn ${isPlaying ? 'playing' : ''}`}
          onClick={onToggle}
          disabled={disabled}
          title="再生/一時停止"
        >
          {isPlaying ? (
            <svg viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
          )}
        </button>

        <button className="ctrl-btn" onClick={onNext} disabled={disabled} title="次へ">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="5 4 15 12 5 20 5 4" />
            <line x1="19" y1="5" x2="19" y2="19" />
          </svg>
        </button>
      </div>

      {/* WPM control */}
      <div className="wpm-section">
        <div className="wpm-presets">
          {WPM_PRESETS.map(p => (
            <button
              key={p.value}
              className={`wpm-preset-btn ${activePreset === p.value ? 'active' : ''}`}
              onClick={() => onWpmChange(p.value)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="wpm-fine">
          <button
            className="wpm-adj-btn"
            onClick={() => onWpmChange(Math.max(60, wpm - 20))}
            title="速度を下げる"
          >
            −
          </button>
          <div className="wpm-display">
            <span className="wpm-value">{wpm}</span>
            <span className="wpm-unit">字/分</span>
          </div>
          <button
            className="wpm-adj-btn"
            onClick={() => onWpmChange(Math.min(1200, wpm + 20))}
            title="速度を上げる"
          >
            ＋
          </button>
        </div>
      </div>
    </div>
  )
}
