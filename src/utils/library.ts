// 本棚（蔵書）の保存層。
// 本文は大きいので localStorage ではなく IndexedDB に置く。
// IndexedDB が使えない環境ではメモリ上に退避し、保存できない旨を呼び出し側に伝える。

export type BookSource =
  | 'paste' | 'sample' | 'txt' | 'html' | 'htm' | 'md'
  | 'pdf' | 'epub' | 'docx' | 'rtf' | 'unknown'

export interface Book {
  id: string
  title: string
  rawText: string
  chunks: string[]
  maxChunkLength: number
  index: number          // 現在位置（文節インデックス）
  total: number          // 文節数
  totalChars: number     // 本文の文字数
  source: BookSource
  addedAt: string        // ISO
  lastReadAt: string | null
  finishedAt: string | null
}

// 一覧表示用。本文と文節を持たない軽い形。
export type BookMeta = Omit<Book, 'rawText' | 'chunks'>

export type BookStatus = 'unread' | 'reading' | 'finished'

export function bookStatus(book: Pick<BookMeta, 'index' | 'finishedAt'>): BookStatus {
  if (book.finishedAt) return 'finished'
  return book.index > 0 ? 'reading' : 'unread'
}

export const STATUS_LABELS: Record<BookStatus, string> = {
  unread: '未読',
  reading: '読書中',
  finished: '読了',
}

export const SOURCE_LABELS: Partial<Record<BookSource, string>> = {
  paste: '貼り付け',
  sample: 'サンプル',
  txt: 'TXT', html: 'HTML', htm: 'HTML', md: 'MD',
  pdf: 'PDF', epub: 'EPUB', docx: 'DOCX', rtf: 'RTF',
}

export function toMeta(book: Book): BookMeta {
  const { rawText: _raw, chunks: _chunks, ...meta } = book
  return meta
}

// 同じ本文を二重に蔵書しないよう、本文からIDを作る（題名は含めない）
export function bookId(rawText: string): string {
  let hash = 0
  const sample = rawText.slice(0, 8000)
  for (let i = 0; i < sample.length; i++) {
    hash = ((hash << 5) - hash + sample.charCodeAt(i)) | 0
  }
  return `book|${rawText.length}|${hash}`
}

// 貼り付けテキストの題名は冒頭の一行から作る
export function deriveTitle(rawText: string): string {
  const firstLine = rawText.split('\n').map(s => s.trim()).find(Boolean) || ''
  const cleaned = firstLine.replace(/^[#>\s　]+/, '')
  if (!cleaned) return '無題'
  return cleaned.length > 28 ? cleaned.slice(0, 28) + '…' : cleaned
}

export type SortOrder = 'lastRead' | 'added' | 'title'

export function sortBooks(books: BookMeta[], order: SortOrder): BookMeta[] {
  const sorted = [...books]
  switch (order) {
    case 'lastRead':
      // 読んだ本を新しい順に。未読は追加順で後ろに置く
      return sorted.sort((a, b) => {
        const ka = a.lastReadAt ?? ''
        const kb = b.lastReadAt ?? ''
        if (ka !== kb) return kb.localeCompare(ka)
        return b.addedAt.localeCompare(a.addedAt)
      })
    case 'added':
      return sorted.sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    case 'title':
      return sorted.sort((a, b) => a.title.localeCompare(b.title, 'ja'))
  }
}

export function filterBooks(books: BookMeta[], query: string): BookMeta[] {
  const q = query.trim().toLowerCase()
  if (!q) return books
  return books.filter(b => b.title.toLowerCase().includes(q))
}

// 残り時間の目安（分）。文節単位の正確な見積もりは読書画面側にあるので、
// 本棚では文字数と進捗からざっくり出す。
export function remainingMinutes(book: BookMeta, wpm: number): number {
  if (book.finishedAt || book.total === 0) return 0
  const ratio = Math.max(0, 1 - book.index / book.total)
  const remainingChars = book.totalChars * ratio
  // 表示速度は wpm（語/分）× 平均3文字
  return remainingChars / (wpm * 3)
}

export function formatMinutes(min: number): string {
  if (min < 1) return '1分未満'
  if (min < 60) return `約${Math.round(min)}分`
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return m > 0 ? `約${h}時間${m}分` : `約${h}時間`
}

// ─── IndexedDB ラッパー ─────────────────────────────────────────────────────

const DB_NAME = 'rsvp-library'
const DB_VERSION = 1
const STORE = 'books'

export class LibraryUnavailableError extends Error {}
export class LibraryQuotaError extends Error {}

let dbPromise: Promise<IDBDatabase> | null = null
// IndexedDB が使えないときの退避先（そのセッション限り）
const memoryFallback = new Map<string, Book>()
let usingFallback = false

export function isUsingFallback(): boolean {
  return usingFallback
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new LibraryUnavailableError('IndexedDB is not available'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new LibraryUnavailableError('open failed'))
    req.onblocked = () => reject(new LibraryUnavailableError('open blocked'))
  })
  // 失敗をキャッシュし続けない
  dbPromise.catch(() => { dbPromise = null })
  return dbPromise
}

function wrapError(err: unknown): Error {
  if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    return new LibraryQuotaError('保存容量が足りません')
  }
  return err instanceof Error ? err : new Error(String(err))
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(db => new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const req = run(transaction.objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(wrapError(req.error))
    transaction.onerror = () => reject(wrapError(transaction.error))
  }))
}

async function withFallback<T>(op: () => Promise<T>, fallback: () => T): Promise<T> {
  if (usingFallback) return fallback()
  try {
    return await op()
  } catch (err) {
    if (err instanceof LibraryQuotaError) throw err
    usingFallback = true
    return fallback()
  }
}

export async function listBookMetas(): Promise<BookMeta[]> {
  const books = await withFallback(
    () => tx<Book[]>('readonly', store => store.getAll() as IDBRequest<Book[]>),
    () => [...memoryFallback.values()],
  )
  return books.map(toMeta)
}

export async function getBook(id: string): Promise<Book | null> {
  const book = await withFallback(
    () => tx<Book | undefined>('readonly', store => store.get(id) as IDBRequest<Book | undefined>),
    () => memoryFallback.get(id),
  )
  return book ?? null
}

export async function putBook(book: Book): Promise<void> {
  await withFallback(
    () => tx('readwrite', store => store.put(book)),
    () => { memoryFallback.set(book.id, book); return book.id },
  )
}

export async function deleteBook(id: string): Promise<void> {
  await withFallback(
    () => tx('readwrite', store => store.delete(id)),
    () => { memoryFallback.delete(id); return undefined },
  )
}

// ─── 旧・読書履歴からの移行 ─────────────────────────────────────────────────

const HISTORY_KEY = 'rsvp-history'
const MIGRATED_KEY = 'rsvp-library-migrated'

interface LegacySession {
  id: string
  title: string
  rawText: string
  chunks: string[]
  maxChunkLength: number
  index: number
  total: number
  savedAt: string
}

export function legacySessionToBook(session: LegacySession): Book {
  return {
    id: bookId(session.rawText),
    title: session.title || deriveTitle(session.rawText),
    rawText: session.rawText,
    chunks: session.chunks,
    maxChunkLength: session.maxChunkLength ?? 5,
    index: session.index ?? 0,
    total: session.total ?? session.chunks.length,
    totalChars: session.rawText.length,
    source: 'unknown',
    addedAt: session.savedAt,
    lastReadAt: session.savedAt,
    finishedAt: null,
  }
}

// 初回だけ旧履歴を本棚へ移す。移行できたら旧キーは消す。
// 戻り値は移行した冊数。
export async function migrateLegacyHistory(): Promise<number> {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return 0
  } catch { return 0 }

  let sessions: LegacySession[] = []
  try {
    sessions = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
  } catch { sessions = [] }

  let migrated = 0
  for (const session of sessions) {
    if (!session.rawText || !Array.isArray(session.chunks)) continue
    await putBook(legacySessionToBook(session))
    migrated++
  }

  // メモリ退避中は永続化できていないので、旧履歴を消さず移行済みにもしない
  if (!usingFallback) {
    try {
      localStorage.removeItem(HISTORY_KEY)
      localStorage.setItem(MIGRATED_KEY, new Date().toISOString())
    } catch {}
  }
  return migrated
}
