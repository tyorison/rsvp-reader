import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { RSVPDisplay } from './components/RSVPDisplay'
import { Controls } from './components/Controls'
import { TextInput } from './components/TextInput'
import { Settings } from './components/Settings'
import { useRSVP } from './hooks/useRSVP'
import { splitJapaneseText, estimateReadingTime } from './utils/textSplitter'
import './App.css'

interface ReadingSession {
  id: string
  title: string
  rawText: string
  chunks: string[]
  maxChunkLength: number
  index: number
  total: number
  savedAt: string
}

const HISTORY_KEY = 'rsvp-history'
const SETTINGS_KEY = 'rsvp-settings'

interface SavedSettings {
  wpm: number
  fontSize: number
  maxChunkLength: number
  theme: 'dark' | 'light'
  showContext: boolean
}

function loadSettings(): Partial<SavedSettings> {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') } catch { return {} }
}

// 同じタイトルの別テキストが履歴で上書きし合わないよう、本文からIDを作る
function sessionId(title: string, rawText: string): string {
  let hash = 0
  const sample = rawText.slice(0, 4000)
  for (let i = 0; i < sample.length; i++) {
    hash = ((hash << 5) - hash + sample.charCodeAt(i)) | 0
  }
  return `${title}|${rawText.length}|${hash}`
}
const MAX_HISTORY = 20
const MAX_RAW_TEXT = 300_000

function loadSessions(): ReadingSession[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]') } catch { return [] }
}
function saveSessions(sessions: ReadingSession[]) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(sessions)) } catch {}
}
function formatTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'たった今'
  if (m < 60) return `${m}分前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}時間前`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}日前`
  return new Date(iso).toLocaleDateString('ja-JP')
}

export default function App() {
  const [saved] = useState(loadSettings)
  const rsvp = useRSVP(saved.wpm ?? 300)
  const [title, setTitle] = useState<string>('')
  const [rawText, setRawText] = useState<string>('')
  const [fontSize, setFontSize] = useState(saved.fontSize ?? 48)
  const [maxChunkLength, setMaxChunkLength] = useState(saved.maxChunkLength ?? 5)
  const [theme, setTheme] = useState<'dark' | 'light'>(saved.theme ?? 'light')
  const [showContext, setShowContext] = useState(saved.showContext ?? true)
  const [showSettings, setShowSettings] = useState(false)
  const [view, setView] = useState<'reader' | 'input'>('input')
  const [sessions, setSessions] = useState<ReadingSession[]>(loadSessions)

  const titleRef = useRef(title)
  const rawTextRef = useRef(rawText)
  const maxChunkLengthRef = useRef(maxChunkLength)
  const pendingSeekRef = useRef<number | null>(null)

  titleRef.current = title
  rawTextRef.current = rawText
  maxChunkLengthRef.current = maxChunkLength

  // 設定を保存して次回起動時に復元する
  useEffect(() => {
    const settings: SavedSettings = {
      wpm: rsvp.wpm, fontSize, maxChunkLength, theme, showContext,
    }
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch {}
  }, [rsvp.wpm, fontSize, maxChunkLength, theme, showContext])

  // Seek after chunks are updated (for history resume)
  useEffect(() => {
    if (pendingSeekRef.current !== null && rsvp.chunks.length > 0) {
      rsvp.seekTo(pendingSeekRef.current)
      pendingSeekRef.current = null
    }
  }, [rsvp.chunks.length, rsvp])

  // Save session whenever reading pauses
  useEffect(() => {
    if (rsvp.isPlaying) return
    const idx = rsvp.currentIndex
    const chunks = rsvp.chunks
    if (!chunks.length || idx <= 0) return

    const t = titleRef.current || '無題'
    const id = sessionId(t, rawTextRef.current)
    if (idx >= chunks.length - 1) {
      // Finished reading — remove from history
      setSessions(prev => {
        const updated = prev.filter(s => s.id !== id)
        saveSessions(updated)
        return updated
      })
      return
    }

    const session: ReadingSession = {
      id,
      title: t,
      rawText: rawTextRef.current.slice(0, MAX_RAW_TEXT),
      chunks,
      maxChunkLength: maxChunkLengthRef.current,
      index: idx,
      total: chunks.length,
      savedAt: new Date().toISOString(),
    }
    setSessions(prev => {
      const filtered = prev.filter(s => s.id !== id)
      const updated = [session, ...filtered].slice(0, MAX_HISTORY)
      saveSessions(updated)
      return updated
    })
  }, [rsvp.isPlaying]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleChunksReady = useCallback((chunks: string[], t?: string, raw?: string) => {
    rsvp.setChunks(chunks)
    if (t) setTitle(t)
    if (raw !== undefined) setRawText(raw)
    setView('reader')
  }, [rsvp])

  const handleSessionResume = useCallback((session: ReadingSession) => {
    rsvp.setChunks(session.chunks)
    setTitle(session.title)
    setRawText(session.rawText)
    setMaxChunkLength(session.maxChunkLength)
    pendingSeekRef.current = session.index
    setView('reader')
  }, [rsvp])

  const handleDeleteSession = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setSessions(prev => {
      const updated = prev.filter(s => s.id !== id)
      saveSessions(updated)
      return updated
    })
  }, [])

  const handleDownloadText = useCallback(() => {
    if (!rawText) return
    const blob = new Blob([rawText], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = (title || 'text') + '.txt'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, [rawText, title])

  const handleMaxChunkLengthChange = useCallback((val: number) => {
    setMaxChunkLength(val)
    maxChunkLengthRef.current = val
    if (rawText) {
      // 分割し直しても読んでいた位置（割合）を保つ
      const ratio = rsvp.chunks.length > 0
        ? rsvp.currentIndex / rsvp.chunks.length
        : 0
      const newChunks = splitJapaneseText(rawText, { maxChunkLength: val })
      rsvp.setChunks(newChunks)
      if (ratio > 0 && newChunks.length > 0) {
        pendingSeekRef.current = Math.floor(ratio * newChunks.length)
      }
    }
  }, [rawText, rsvp])

  const remainingMs = useMemo(
    () => estimateReadingTime(rsvp.chunks.slice(rsvp.currentIndex), rsvp.wpm),
    [rsvp.chunks, rsvp.currentIndex, rsvp.wpm],
  )
  const currentChunk = rsvp.chunks[rsvp.currentIndex] || ''
  const prevChunk = rsvp.chunks[rsvp.currentIndex - 1]
  const nextChunk = rsvp.chunks[rsvp.currentIndex + 1]

  return (
    <div className={`app ${theme}`}>
      <header className="app-header">
        <div className="header-left">
          <span className="app-logo">速</span>
          <h1 className="app-title">RSVP 速読</h1>
        </div>
        <div className="header-right">
          {view === 'reader' && rawText && (
            <button className="header-btn icon-btn" onClick={handleDownloadText} title="テキストとして保存">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>
          )}
          {view === 'reader' && (
            <button className="header-btn" onClick={() => setView('input')}>
              テキスト変更
            </button>
          )}
          <button
            className={`header-btn icon-btn ${showSettings ? 'active' : ''}`}
            onClick={() => setShowSettings(p => !p)}
            title="設定"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      <div className="app-body">
        <main className="main-content">
          {view === 'input' ? (
            <div className="input-view">
              {sessions.length > 0 && (
                <section className="history-section">
                  <h3 className="history-heading">読書履歴</h3>
                  <div className="history-list">
                    {sessions.map(s => {
                      const pct = Math.round((s.index / s.total) * 100)
                      return (
                        <div key={s.id} className="history-card" onClick={() => handleSessionResume(s)}>
                          <div className="history-card-body">
                            <div className="history-title">{s.title}</div>
                            <div className="history-meta">
                              <span className="history-progress-text">{s.index + 1} / {s.total}（{pct}%）</span>
                              <span className="history-time">{formatTime(s.savedAt)}</span>
                            </div>
                            <div className="history-progress-bar">
                              <div className="history-progress-fill" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <div className="history-card-actions">
                            <span className="history-resume-label">続きから</span>
                            <button
                              className="history-delete-btn"
                              onClick={e => handleDeleteSession(s.id, e)}
                              title="削除"
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}
              <div className="input-view-header">
                <h2>テキストを選択してください</h2>
                <p>日本語テキストを自動で最適な文節に分割して速読します</p>
              </div>
              <TextInput
                onChunksReady={handleChunksReady}
                splitOptions={{ maxChunkLength }}
              />
            </div>
          ) : (
            <div className="reader-view">
              {title && <div className="reader-title">{title}</div>}
              <RSVPDisplay
                chunk={currentChunk}
                prevChunk={showContext ? prevChunk : undefined}
                nextChunk={showContext ? nextChunk : undefined}
                isPlaying={rsvp.isPlaying}
                fontSize={fontSize}
                onTap={rsvp.toggle}
                onSwipeLeft={rsvp.next}
                onSwipeRight={rsvp.rewind}
              />
              <Controls
                isPlaying={rsvp.isPlaying}
                currentIndex={rsvp.currentIndex}
                totalChunks={rsvp.chunks.length}
                wpm={rsvp.wpm}
                onToggle={rsvp.toggle}
                onRestart={rsvp.restart}
                onPrev={rsvp.prev}
                onNext={rsvp.next}
                onRewind={rsvp.rewind}
                remainingMs={remainingMs}
                onSeek={rsvp.seekTo}
                onWpmChange={rsvp.setWpm}
                disabled={rsvp.chunks.length === 0}
              />
            </div>
          )}
        </main>

        {showSettings && (
          <aside className="settings-panel-wrapper settings-sidebar-desktop">
            <Settings
              fontSize={fontSize}
              onFontSizeChange={setFontSize}
              maxChunkLength={maxChunkLength}
              onMaxChunkLengthChange={handleMaxChunkLengthChange}
              theme={theme}
              onThemeChange={setTheme}
              showContext={showContext}
              onShowContextChange={setShowContext}
              onClose={() => setShowSettings(false)}
            />
          </aside>
        )}
      </div>

      {showSettings && (
        <>
          <div
            className="settings-backdrop"
            onClick={() => setShowSettings(false)}
          />
          <aside className="settings-panel-wrapper settings-sheet-mobile">
            <div className="settings-drag-handle" />
            <Settings
              fontSize={fontSize}
              onFontSizeChange={setFontSize}
              maxChunkLength={maxChunkLength}
              onMaxChunkLengthChange={handleMaxChunkLengthChange}
              theme={theme}
              onThemeChange={setTheme}
              showContext={showContext}
              onShowContextChange={setShowContext}
              onClose={() => setShowSettings(false)}
            />
          </aside>
        </>
      )}
    </div>
  )
}
