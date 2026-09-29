import { useState, useEffect, useCallback, useRef } from 'react'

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
  seekTo: (index: number) => void
  setWpm: (wpm: number) => void
  setChunks: (chunks: string[]) => void
}

const DEFAULT_WPM = 300
const AVG_CHARS_PER_WORD = 3

function calcInterval(wpm: number, chunkLen: number): number {
  const words = Math.max(chunkLen, 1) / AVG_CHARS_PER_WORD
  return (words / wpm) * 60 * 1000
}

export function useRSVP(): RSVPState & RSVPControls {
  const [chunks, setChunks] = useState<string[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [wpm, setWpmState] = useState(DEFAULT_WPM)

  const chunksRef = useRef(chunks)
  const indexRef = useRef(currentIndex)
  const wpmRef = useRef(wpm)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  chunksRef.current = chunks
  indexRef.current = currentIndex
  wpmRef.current = wpm

  const scheduleNext = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)

    const idx = indexRef.current
    const allChunks = chunksRef.current

    if (idx >= allChunks.length - 1) {
      setIsPlaying(false)
      return
    }

    const chunk = allChunks[idx]
    const delay = calcInterval(wpmRef.current, chunk.trim().length)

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
      scheduleNext()
    } else {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [isPlaying, scheduleNext])

  const play = useCallback(() => {
    if (indexRef.current >= chunksRef.current.length - 1) {
      setCurrentIndex(0)
      indexRef.current = 0
    }
    setIsPlaying(true)
  }, [])

  const pause = useCallback(() => setIsPlaying(false), [])

  const toggle = useCallback(() => {
    setIsPlaying(prev => !prev)
  }, [])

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

  const seekTo = useCallback((index: number) => {
    setIsPlaying(false)
    const clamped = Math.max(0, Math.min(index, chunksRef.current.length - 1))
    setCurrentIndex(clamped)
    indexRef.current = clamped
  }, [])

  const setWpm = useCallback((value: number) => {
    setWpmState(value)
    wpmRef.current = value
  }, [])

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
    seekTo,
    setWpm,
    setChunks: setChunksCallback,
  }
}
