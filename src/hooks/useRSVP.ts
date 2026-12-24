import { useState, useEffect, useCallback, useRef } from 'react'
import { chunkIntervalMs } from '../utils/textSplitter'

export interface RSVPState {
  chunks: string[]
  currentIndex: number
  isPlaying: boolean
  wpm: number
}

export interface RSVPControls {
  play: () => void
  pause: () => void
  toggle: () => void
  restart: () => void
  next: () => void
  prev: () => void
  rewind: () => void
  seekTo: (index: number) => void
  setWpm: (wpm: number) => void
  setChunks: (chunks: string[]) => void
}

const DEFAULT_WPM = 300
// 再生開始直後はゆっくり入って目を慣らす（60%→100%を約1.5秒で）
const RAMP_MS = 1500
const RAMP_START_FACTOR = 0.6
// 「少し戻る」で文頭が見つからない場合に戻る文節数
const REWIND_FALLBACK = 10
const REWIND_MAX_SEARCH = 40

export function useRSVP(initialWpm: number = DEFAULT_WPM): RSVPState & RSVPControls {
  const [chunks, setChunks] = useState<string[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [wpm, setWpmState] = useState(initialWpm)

  const chunksRef = useRef(chunks)
  const indexRef = useRef(currentIndex)
  const wpmRef = useRef(wpm)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playingRef = useRef(false)
  const playStartedAtRef = useRef(0)

  chunksRef.current = chunks
  indexRef.current = currentIndex
  wpmRef.current = wpm
  playingRef.current = isPlaying

  const scheduleNext = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)

    const idx = indexRef.current
    const allChunks = chunksRef.current

    if (idx >= allChunks.length - 1) {
      setIsPlaying(false)
      return
    }

    const chunk = allChunks[idx]
    // 句読点の間を含む基本間隔に、開始直後のランプを掛ける
    const elapsed = Date.now() - playStartedAtRef.current
    const ramp = elapsed >= RAMP_MS
      ? 1
      : RAMP_START_FACTOR + (1 - RAMP_START_FACTOR) * (elapsed / RAMP_MS)
    const delay = chunkIntervalMs(chunk, wpmRef.current) / ramp

    timerRef.current = setTimeout(() => {
      setCurrentIndex(prev => {
        const next = prev + 1
        indexRef.current = next
        return next
      })
      scheduleNext()
    }, delay)
  }, [])

  useEffect(() => {
    if (isPlaying) {
      playStartedAtRef.current = Date.now()
      scheduleNext()
    } else {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [isPlaying, scheduleNext])

  // 再生中は画面を消灯させない（対応ブラウザのみ、失敗しても無視）
  useEffect(() => {
    if (!isPlaying) return
    let lock: { release: () => Promise<void> } | null = null
    let cancelled = false
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
    }
    nav.wakeLock?.request('screen')
      .then(l => { if (cancelled) l.release().catch(() => {}); else lock = l })
      .catch(() => {})
    return () => {
      cancelled = true
      lock?.release().catch(() => {})
    }
  }, [isPlaying])

  const play = useCallback(() => {
    if (indexRef.current >= chunksRef.current.length - 1) {
      setCurrentIndex(0)
      indexRef.current = 0
    }
    setIsPlaying(true)
  }, [])

  const pause = useCallback(() => setIsPlaying(false), [])

  const toggle = useCallback(() => {
    if (playingRef.current) {
      setIsPlaying(false)
    } else {
      play()
    }
  }, [play])

  const restart = useCallback(() => {
    setIsPlaying(false)
    setCurrentIndex(0)
    indexRef.current = 0
  }, [])

  const next = useCallback(() => {
    setIsPlaying(false)
    setCurrentIndex(prev => {
      const next = Math.min(prev + 1, chunksRef.current.length - 1)
      indexRef.current = next
      return next
    })
  }, [])

  const prev = useCallback(() => {
    setIsPlaying(false)
    setCurrentIndex(prev => {
      const next = Math.max(prev - 1, 0)
      indexRef.current = next
      return next
    })
  }, [])

  // 前の文の頭へ戻る（見つからなければ10文節戻る）。再生状態は維持する
  const rewind = useCallback(() => {
    const allChunks = chunksRef.current
    const idx = indexRef.current
    let target = Math.max(0, idx - REWIND_FALLBACK)
    const floor = Math.max(0, idx - REWIND_MAX_SEARCH)
    for (let i = idx - 1; i >= floor; i--) {
      if (/[。！？…\n][」』）)】]*$/.test(allChunks[i].trim())) {
        target = i + 1
        // 文頭にほぼ居る場合は、もう1文前まで戻る
        if (idx - target <= 1 && i > floor) {
          for (let j = i - 1; j >= floor; j--) {
            if (/[。！？…\n][」』）)】]*$/.test(allChunks[j].trim())) {
              target = j + 1
              break
            }
            if (j === floor) target = floor
          }
        }
        break
      }
    }
    if (target >= idx) target = Math.max(0, idx - REWIND_FALLBACK)
    setCurrentIndex(target)
    indexRef.current = target
    if (playingRef.current) scheduleNext()
  }, [scheduleNext])

  const seekTo = useCallback((index: number) => {
    setIsPlaying(false)
    const clamped = Math.max(0, Math.min(index, chunksRef.current.length - 1))
    setCurrentIndex(clamped)
    indexRef.current = clamped
  }, [])

  const setWpm = useCallback((value: number) => {
    setWpmState(value)
    wpmRef.current = value
    // 再生中なら今の文節から新しい速度で数え直す
    if (playingRef.current) scheduleNext()
  }, [scheduleNext])

  const setChunksCallback = useCallback((newChunks: string[]) => {
    setChunks(newChunks)
    chunksRef.current = newChunks
    setCurrentIndex(0)
    indexRef.current = 0
    setIsPlaying(false)
  }, [])

  return {
    chunks,
    currentIndex,
    isPlaying,
    wpm,
    play,
    pause,
    toggle,
    restart,
    next,
    prev,
    rewind,
    seekTo,
    setWpm,
    setChunks: setChunksCallback,
  }
}
