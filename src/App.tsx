import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { RSVPDisplay } from './components/RSVPDisplay'
import { Controls } from './components/Controls'
import { TextInput } from './components/TextInput'
import { Bookshelf } from './components/Bookshelf'
import {
  Book, BookMeta, BookSource, bookId, deriveTitle, toMeta,
  listBookMetas, getBook, putBook, deleteBook,
  migrateLegacyHistory, isUsingFallback, LibraryQuotaError,
} from './utils/library'
import { Settings } from './components/Settings'
import { useRSVP } from './hooks/useRSVP'
import { splitJapaneseText, estimateReadingTime } from './utils/textSplitter'
import './App.css'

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
  const [books, setBooks] = useState<BookMeta[]>([])
  const [libraryError, setLibraryError] = useState('')

  const maxChunkLengthRef = useRef(maxChunkLength)
  const pendingSeekRef = useRef<number | null>(null)
  // 読書中の本（全文つき）。進捗保存はこれを更新して書き戻す
  const currentBookRef = useRef<Book | null>(null)
  const indexRef = useRef(0)
  const chunksLengthRef = useRef(0)

  maxChunkLengthRef.current = maxChunkLength
  indexRef.current = rsvp.currentIndex
  chunksLengthRef.current = rsvp.chunks.length

  const reportLibraryError = useCallback((err: unknown) => {
    if (err instanceof LibraryQuotaError) {
      setLibraryError('保存容量が足りず、本棚に保存できませんでした。不要な本を削除してください。')
    } else if (isUsingFallback()) {
      setLibraryError('この環境では本棚を保存できません。閉じると蔵書は消えます。')
    } else {
      setLibraryError('本棚への保存に失敗しました。')
    }
  }, [])

  const upsertBookMeta = useCallback((book: Book) => {
    setBooks(prev => {
      const meta = toMeta(book)
      const i = prev.findIndex(b => b.id === book.id)
      if (i === -1) return [meta, ...prev]
      const next = [...prev]
      next[i] = meta
      return next
    })
  }, [])

  const persistBook = useCallback(async (book: Book) => {
    upsertBookMeta(book)
    try {
      await putBook(book)
      if (isUsingFallback()) reportLibraryError(null)
    } catch (err) {
      reportLibraryError(err)
    }
  }, [upsertBookMeta, reportLibraryError])

  // 起動時：旧・読書履歴を本棚へ移してから蔵書を読み込む
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await migrateLegacyHistory()
        const metas = await listBookMetas()
        if (cancelled) return
        setBooks(metas)
        if (isUsingFallback()) reportLibraryError(null)
      } catch (err) {
        if (!cancelled) reportLibraryError(err)
      }
    })()
    return () => { cancelled = true }
  }, [reportLibraryError])

  // 設定を保存して次回起動時に復元する
  useEffect(() => {
    const settings: SavedSettings = {
      wpm: rsvp.wpm, fontSize, maxChunkLength, theme, showContext,
    }
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch {}
  }, [rsvp.wpm, fontSize, maxChunkLength, theme, showContext])

  // Seek after chunks are updated (for resuming a book)
  useEffect(() => {
    if (pendingSeekRef.current !== null && rsvp.chunks.length > 0) {
      rsvp.seekTo(pendingSeekRef.current)
      pendingSeekRef.current = null
    }
  }, [rsvp.chunks.length, rsvp])

  // 現在位置を本棚へ書き戻す。最後まで読んだら読了として残す
  const saveProgress = useCallback(() => {
    const book = currentBookRef.current
    if (!book) return
    const idx = indexRef.current
    const total = chunksLengthRef.current
    if (total === 0) return
    const finished = idx >= total - 1
    const updated: Book = {
      ...book,
      index: idx,
      total,
      lastReadAt: new Date().toISOString(),
      finishedAt: finished ? (book.finishedAt ?? new Date().toISOString()) : null,
    }
    currentBookRef.current = updated
    void persistBook(updated)
  }, [persistBook])

  // 一時停止のたびに進捗を保存する
  const wasPlayingRef = useRef(false)
  useEffect(() => {
    if (rsvp.isPlaying) {
      wasPlayingRef.current = true
      return
    }
    if (wasPlayingRef.current) {
      wasPlayingRef.current = false
      saveProgress()
    }
  }, [rsvp.isPlaying, saveProgress])

  // 再生中も定期的に保存し、アプリが落ちても位置が残るようにする
  useEffect(() => {
    if (!rsvp.isPlaying) return
    const timer = setInterval(saveProgress, 20_000)
    return () => clearInterval(timer)
  }, [rsvp.isPlaying, saveProgress])

  const openBookInReader = useCallback((book: Book, fromStart: boolean) => {
    currentBookRef.current = book
    rsvp.setChunks(book.chunks)
    setTitle(book.title)
    setRawText(book.rawText)
    setMaxChunkLength(book.maxChunkLength)
    maxChunkLengthRef.current = book.maxChunkLength
    pendingSeekRef.current = fromStart ? 0 : book.index
    if (fromStart && book.finishedAt) {
      // 読み直し始めたら読了の印は外す
      const reopened = { ...book, index: 0, finishedAt: null }
      currentBookRef.current = reopened
      void persistBook(reopened)
    }
    setView('reader')
  }, [rsvp, persistBook])

  // 新しいテキストは本棚に収めてから読み始める。同じ本文があればその本を開く
  const handleChunksReady = useCallback(async (
    chunks: string[],
    t?: string,
    raw?: string,
    source: BookSource = 'paste',
  ) => {
    if (raw === undefined) {
      rsvp.setChunks(chunks)
      if (t) setTitle(t)
      setView('reader')
      return
    }
    const id = bookId(raw)
    let existing: Book | null = null
    try { existing = await getBook(id) } catch (err) { reportLibraryError(err) }
    if (existing) {
      const updated: Book = {
        ...existing,
        title: t || existing.title,
        chunks,
        maxChunkLength: maxChunkLengthRef.current,
        total: chunks.length,
        totalChars: raw.length,
      }
      await persistBook(updated)
      openBookInReader(updated, false)
      return
    }
    const book: Book = {
      id,
      title: t || deriveTitle(raw),
      rawText: raw,
      chunks,
      maxChunkLength: maxChunkLengthRef.current,
      index: 0,
      total: chunks.length,
      totalChars: raw.length,
      source,
      addedAt: new Date().toISOString(),
      lastReadAt: null,
      finishedAt: null,
    }
    await persistBook(book)
    openBookInReader(book, true)
  }, [rsvp, persistBook, openBookInReader, reportLibraryError])

  const handleOpenBook = useCallback(async (meta: BookMeta, fromStart: boolean) => {
    let book: Book | null = null
    try { book = await getBook(meta.id) } catch (err) { reportLibraryError(err) }
    if (!book) {
      setLibraryError('この本の本文が見つかりませんでした。')
      return
    }
    openBookInReader(book, fromStart)
  }, [openBookInReader, reportLibraryError])

  const handleRenameBook = useCallback(async (meta: BookMeta, newTitle: string) => {
    let book: Book | null = null
    try { book = await getBook(meta.id) } catch (err) { reportLibraryError(err) }
    if (!book) return
    const updated = { ...book, title: newTitle }
    if (currentBookRef.current?.id === meta.id) {
      currentBookRef.current = updated
      setTitle(newTitle)
    }
    await persistBook(updated)
  }, [persistBook, reportLibraryError])

  const handleDeleteBook = useCallback(async (meta: BookMeta) => {
    setBooks(prev => prev.filter(b => b.id !== meta.id))
    if (currentBookRef.current?.id === meta.id) currentBookRef.current = null
    try {
      await deleteBook(meta.id)
    } catch (err) {
      reportLibraryError(err)
    }
  }, [reportLibraryError])

  const handleBackToShelf = useCallback(() => {
    rsvp.pause()
    saveProgress()
    setView('input')
  }, [rsvp, saveProgress])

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
      const newIndex = ratio > 0 && newChunks.length > 0
        ? Math.floor(ratio * newChunks.length)
        : 0
      if (ratio > 0 && newChunks.length > 0) {
        pendingSeekRef.current = newIndex
      }
      const book = currentBookRef.current
      if (book) {
        const updated: Book = {
          ...book, chunks: newChunks, maxChunkLength: val,
          index: newIndex, total: newChunks.length,
        }
        currentBookRef.current = updated
        void persistBook(updated)
      }
    }
  }, [rawText, rsvp, persistBook])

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
            <button className="header-btn" onClick={handleBackToShelf}>
              本棚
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
              {libraryError && (
                <div className="library-error" role="alert">{libraryError}</div>
              )}
              <Bookshelf
                books={books}
                wpm={rsvp.wpm}
                onOpen={handleOpenBook}
                onRename={handleRenameBook}
                onDelete={handleDeleteBook}
              />
              <div className="input-view-header">
                <h2>{books.length > 0 ? '新しく読む' : 'テキストを選択してください'}</h2>
                <p>日本語テキストを自動で最適な文節に分割して速読します。読んだ本は本棚に残ります</p>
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
