import { useMemo, useState } from 'react'
import {
  BookMeta, SortOrder, STATUS_LABELS, SOURCE_LABELS,
  bookStatus, sortBooks, filterBooks, remainingMinutes, formatMinutes,
} from '../utils/library'

interface BookshelfProps {
  books: BookMeta[]
  wpm: number
  onOpen: (book: BookMeta, fromStart: boolean) => void
  onRename: (book: BookMeta, title: string) => void
  onDelete: (book: BookMeta) => void
}

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: 'lastRead', label: '最近読んだ順' },
  { value: 'added', label: '追加順' },
  { value: 'title', label: '題名順' },
]

function formatDate(iso: string): string {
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

export function Bookshelf({ books, wpm, onOpen, onRename, onDelete }: BookshelfProps) {
  const [sort, setSort] = useState<SortOrder>('lastRead')
  const [query, setQuery] = useState('')
  const [menuId, setMenuId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const visible = useMemo(
    () => sortBooks(filterBooks(books, query), sort),
    [books, query, sort],
  )

  if (books.length === 0) return null

  const closePanels = () => {
    setMenuId(null)
    setRenamingId(null)
    setConfirmDeleteId(null)
  }

  return (
    <section className="shelf-section">
      <div className="shelf-header">
        <h3 className="shelf-heading">本棚<span className="shelf-count">{books.length}冊</span></h3>
        <div className="shelf-tools">
          <input
            className="shelf-search"
            type="search"
            placeholder="題名で探す"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="本棚を題名で探す"
          />
          <div className="shelf-sort" role="group" aria-label="並び順">
            {SORT_OPTIONS.map(opt => (
              <button
                key={opt.value}
                className={`shelf-sort-btn ${sort === opt.value ? 'active' : ''}`}
                onClick={() => setSort(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="shelf-empty">「{query}」に合う本はありません。</p>
      ) : (
        <div className="shelf-grid">
          {visible.map(book => {
            const status = bookStatus(book)
            const pct = book.total > 0
              ? Math.min(100, Math.round(((book.index + (status === 'finished' ? 1 : 0)) / book.total) * 100))
              : 0
            const sourceLabel = SOURCE_LABELS[book.source]
            const menuOpen = menuId === book.id
            return (
              <div key={book.id} className="book-card">
                <button
                  className="book-cover"
                  onClick={() => onOpen(book, status === 'finished')}
                  aria-label={`${book.title}を${status === 'reading' ? '続きから' : ''}読む`}
                >
                  <span className="book-cover-spine" aria-hidden="true" />
                  <span className="book-cover-title">{book.title}</span>
                  {sourceLabel && <span className="book-cover-source">{sourceLabel}</span>}
                  {status === 'finished' && (
                    <span className="book-stamp" aria-hidden="true">読了</span>
                  )}
                </button>

                <div className="book-meta">
                  <div className="book-meta-line">
                    <span className="book-status">{STATUS_LABELS[status]}</span>
                    {status === 'reading' && (
                      <span className="book-meta-detail">
                        {pct}%・残り{formatMinutes(remainingMinutes(book, wpm))}
                      </span>
                    )}
                    {status === 'unread' && (
                      <span className="book-meta-detail">
                        {formatMinutes(remainingMinutes(book, wpm))}
                      </span>
                    )}
                    {status === 'finished' && book.finishedAt && (
                      <span className="book-meta-detail">{formatDate(book.finishedAt)}</span>
                    )}
                  </div>
                  <div className="book-progress-bar" aria-hidden="true">
                    <div
                      className="book-progress-fill"
                      style={{ width: `${status === 'finished' ? 100 : pct}%` }}
                    />
                  </div>
                  <div className="book-meta-sub">
                    <span>{book.totalChars.toLocaleString('ja-JP')}字</span>
                    <span>{book.lastReadAt ? `${formatDate(book.lastReadAt)}に読んだ` : `${formatDate(book.addedAt)}に追加`}</span>
                  </div>
                </div>

                {renamingId === book.id ? (
                  <form
                    className="book-rename"
                    onSubmit={e => {
                      e.preventDefault()
                      const t = renameText.trim()
                      if (t) onRename(book, t)
                      closePanels()
                    }}
                  >
                    <input
                      className="book-rename-input"
                      value={renameText}
                      onChange={e => setRenameText(e.target.value)}
                      autoFocus
                      aria-label="新しい題名"
                    />
                    <div className="book-action-row">
                      <button type="submit" className="book-action-btn primary">保存</button>
                      <button type="button" className="book-action-btn" onClick={closePanels}>やめる</button>
                    </div>
                  </form>
                ) : confirmDeleteId === book.id ? (
                  <div className="book-confirm">
                    <p className="book-confirm-text">本棚から消しますか。</p>
                    <div className="book-action-row">
                      <button
                        className="book-action-btn danger"
                        onClick={() => { onDelete(book); closePanels() }}
                      >
                        消す
                      </button>
                      <button className="book-action-btn" onClick={closePanels}>やめる</button>
                    </div>
                  </div>
                ) : menuOpen ? (
                  <div className="book-action-row book-menu">
                    {status === 'reading' && (
                      <button className="book-action-btn" onClick={() => { onOpen(book, false); closePanels() }}>
                        続きから
                      </button>
                    )}
                    <button className="book-action-btn" onClick={() => { onOpen(book, true); closePanels() }}>
                      最初から
                    </button>
                    <button
                      className="book-action-btn"
                      onClick={() => { setRenamingId(book.id); setRenameText(book.title); setMenuId(null) }}
                    >
                      題名
                    </button>
                    <button
                      className="book-action-btn"
                      onClick={() => { setConfirmDeleteId(book.id); setMenuId(null) }}
                    >
                      削除
                    </button>
                  </div>
                ) : (
                  <button
                    className="book-menu-btn"
                    onClick={() => setMenuId(book.id)}
                    aria-label={`${book.title}の操作`}
                  >
                    操作
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
