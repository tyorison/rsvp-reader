import { useState, useCallback } from 'react'
import { RSVPDisplay } from './components/RSVPDisplay'
import { Controls } from './components/Controls'
import { TextInput } from './components/TextInput'
import { Settings } from './components/Settings'
import { useRSVP } from './hooks/useRSVP'
import { splitJapaneseText } from './utils/textSplitter'
import './App.css'

export default function App() {
  const rsvp = useRSVP()
  const [title, setTitle] = useState<string>('')
  const [rawText, setRawText] = useState<string>('')
  const [fontSize, setFontSize] = useState(48)
  const [maxChunkLength, setMaxChunkLength] = useState(5)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [showContext, setShowContext] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  const [view, setView] = useState<'reader' | 'input'>('input')

  const handleChunksReady = useCallback((chunks: string[], t?: string, raw?: string) => {
    rsvp.setChunks(chunks)
    if (t) setTitle(t)
    if (raw !== undefined) setRawText(raw)
    setView('reader')
  }, [rsvp])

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
    if (rawText) {
      const newChunks = splitJapaneseText(rawText, { maxChunkLength: val })
      rsvp.setChunks(newChunks)
    }
  }, [rawText, rsvp])

  const currentChunk = rsvp.chunks[rsvp.currentIndex] || ''
  const prevChunk = rsvp.chunks[rsvp.currentIndex - 1]
  const nextChunk = rsvp.chunks[rsvp.currentIndex + 1]

  return (
    <div className={`app ${theme}`}>
      <header className="app-header">
        <div className="header-left">
          <span className="app-logo">⚡</span>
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
        {/* Desktop sidebar — only rendered outside sheet on wide screens via CSS */}
        <main className="main-content">
          {view === 'input' ? (
            <div className="input-view">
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
                onSwipeRight={rsvp.prev}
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
                onSeek={rsvp.seekTo}
                onWpmChange={rsvp.setWpm}
                disabled={rsvp.chunks.length === 0}
              />
            </div>
          )}
        </main>

        {/* Desktop: sidebar inside app-body for flex layout */}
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

      {/* Mobile: bottom sheet + backdrop */}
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
