export type SupportedFormat = 'txt' | 'html' | 'htm' | 'md' | 'pdf' | 'epub' | 'docx' | 'rtf'

export interface ParseResult {
  text: string
  title?: string
}

export type ProgressCallback = (message: string, percent: number) => void

// ─── Helpers ──────────────────────────────────────────────────────────────────

function readAsText(file: File, encoding = 'UTF-8'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = e => resolve(e.target?.result as string)
    reader.onerror = reject
    reader.readAsText(file, encoding)
  })
}

function readAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = e => resolve(e.target?.result as ArrayBuffer)
    reader.onerror = reject
    reader.readAsArrayBuffer(file)
  })
}

// ─── Simple formats ───────────────────────────────────────────────────────────

async function parseTxt(file: File): Promise<ParseResult> {
  const text = await readAsText(file)
  return { text, title: file.name.replace(/\.[^.]+$/, '') }
}

async function parseHtml(file: File): Promise<ParseResult> {
  const html = await readAsText(file)
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, nav, footer, header').forEach(el => el.remove())
  const title = doc.querySelector('title')?.textContent || file.name.replace(/\.[^.]+$/, '')
  const text = doc.body?.innerText || doc.body?.textContent || ''
  return { text: text.trim(), title }
}

async function parseMd(file: File): Promise<ParseResult> {
  let text = await readAsText(file)
  text = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`{1,3}[^`]*`{1,3}/g, '')
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^---+$/gm, '')
  return { text: text.trim(), title: file.name.replace(/\.[^.]+$/, '') }
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

interface PdfItem {
  str: string
  x: number   // 0–1, left → right
  y: number   // 0–1, bottom → top
}

// ヘッダー/フッター候補を集めるためのゾーン（繰り返し検出用のみ、本文除外には使わない）
const HEADER_ZONE = 0.92
const FOOTER_ZONE = 0.08

// 同じ行とみなすY軸の許容誤差（OCR文字ごとにY値がわずかにズレるため余裕を持たせる）
const LINE_TOL = 0.025

/** テキストアイテム群を行単位の文字列に変換 */
function itemsToText(items: PdfItem[]): string {
  if (items.length === 0) return ''

  // 上→下, 左→右 でソート
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x)

  const lines: string[] = []
  let lineY = sorted[0].y
  let line = ''

  for (const item of sorted) {
    if (Math.abs(item.y - lineY) > LINE_TOL) {
      if (line.trim()) lines.push(line.trim())
      line = item.str
      lineY = item.y
    } else {
      line += item.str
    }
  }
  if (line.trim()) lines.push(line.trim())

  return lines.join('\n')
}

/** ページ番号・記号だけの文字列かどうか */
function isPageNumber(s: string): boolean {
  return /^[\d\s\-―–—・|｜/\\.,。、]+$/.test(s.trim())
}

const CHUNK_SIZE = 3 * 1024 * 1024 // 3MB（Base64後も6MB以内に収まる）

async function parsePdfServerSide(
  file: File,
  onProgress?: ProgressCallback
): Promise<ParseResult> {
  // pdfjs-distがArrayBufferをdetachするため、Fileから再読み込み
  const freshBuffer = await readAsArrayBuffer(file)
  const data = new Uint8Array(freshBuffer)
  const totalChunks = Math.ceil(data.length / CHUNK_SIZE)
  const uploadId = Math.random().toString(36).slice(2) + Date.now().toString(36)

  // チャンクごとにアップロード
  for (let i = 0; i < totalChunks; i++) {
    onProgress?.(
      `サーバーにアップロード中... (${i + 1}/${totalChunks})`,
      Math.round(((i + 1) / totalChunks) * 60)
    )
    const chunk = data.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
    const res = await fetch(`/api/pdf-chunk?id=${uploadId}&n=${i}`, {
      method: 'POST',
      body: chunk,
      headers: { 'Content-Type': 'application/octet-stream' },
    })
    if (!res.ok) throw new Error(`アップロードに失敗しました (chunk ${i})`)
  }

  onProgress?.('サーバーで解析中...', 70)

  const res = await fetch(`/api/pdf-process?id=${uploadId}&total=${totalChunks}`)
  const json = await res.json() as { text?: string; error?: string }

  if (!res.ok || json.error) {
    throw new Error(
      json.error ||
      'サーバーでのテキスト抽出に失敗しました。\n\nこのPDFは対応していない形式の可能性があります。\n' +
      'PDFリーダーで全選択→コピーして「テキスト入力」タブに貼り付けてください。'
    )
  }

  onProgress?.('完了', 100)
  return { text: json.text!, title: file.name.replace(/\.[^.]+$/, '') }
}

async function parsePdf(
  file: File,
  onProgress?: ProgressCallback
): Promise<ParseResult> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')

  const pdfjsVersion = (await import('pdfjs-dist/package.json')).default.version
  if (!GlobalWorkerOptions.workerSrc) {
    GlobalWorkerOptions.workerSrc =
      `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsVersion}/pdf.worker.min.mjs`
  }

  const buffer = await readAsArrayBuffer(file)
  const pdf = await getDocument({
    data: buffer,
    // 日本語CIDフォント用CMap（ビルド時にnode_modulesからpublic/cmapsにコピー済み）
    cMapUrl: '/cmaps/',
    cMapPacked: true,
  }).promise
  const numPages = pdf.numPages

  onProgress?.('PDFを解析中...', 0)

  // ── 1. 全ページのテキストアイテムを位置付きで収集 ─────────────────────────
  interface PageData { main: PdfItem[]; header: string; footer: string }
  const pageData: PageData[] = []
  let totalChars = 0
  let totalItems = 0  // 空文字列含む全テキストアイテム数

  for (let i = 1; i <= numPages; i++) {
    onProgress?.(`ページを読み込み中... (${i}/${numPages})`, (i / numPages) * 70)

    const page = await pdf.getPage(i)
    const vp = page.getViewport({ scale: 1 })
    const content = await page.getTextContent({ includeMarkedContent: true })

    const all: PdfItem[] = []
    for (const raw of content.items) {
      if (!('str' in raw)) continue
      totalItems++
      if (!raw.str.trim()) continue
      all.push({
        str: raw.str,
        x: raw.transform[4] / vp.width,
        y: raw.transform[5] / vp.height,
      })
      totalChars += raw.str.length
    }

    const header = all.filter(it => it.y > HEADER_ZONE).map(it => it.str).join('').trim()
    const footer = all.filter(it => it.y < FOOTER_ZONE).map(it => it.str).join('').trim()

    pageData.push({ main: all, header, footer })
  }

  // ── 2. クライアント側で取得できない場合はサーバーサイドにフォールバック ────────
  if (totalChars < 10) {
    return parsePdfServerSide(file, onProgress)
  }

  // ── 3. 繰り返しヘッダー・フッターを検出して除去 ─────────────────────────────
  onProgress?.('ヘッダー・フッターを解析中...', 75)

  const threshold = Math.max(2, Math.ceil(numPages * 0.25))

  const headerCount = new Map<string, number>()
  const footerCount = new Map<string, number>()

  for (const { header, footer } of pageData) {
    if (header && !isPageNumber(header)) {
      headerCount.set(header, (headerCount.get(header) ?? 0) + 1)
    }
    if (footer && !isPageNumber(footer)) {
      footerCount.set(footer, (footerCount.get(footer) ?? 0) + 1)
    }
  }

  const repeatedHeaders = new Set(
    [...headerCount.entries()].filter(([, c]) => c >= threshold).map(([t]) => t)
  )
  const repeatedFooters = new Set(
    [...footerCount.entries()].filter(([, c]) => c >= threshold).map(([t]) => t)
  )

  // ── 4. 本文テキストを構成 ─────────────────────────────────────────────────
  onProgress?.('本文を組み立て中...', 90)

  const pages: string[] = []

  for (const { main } of pageData) {
    // ヘッダー・フッターゾーンに残ったアイテムも再確認して除外
    const cleanItems = main.filter(it => {
      const lineStr = it.str.trim()
      if (!lineStr) return false
      // ページ番号のみの行は除外
      if (isPageNumber(lineStr)) return false
      return true
    })

    let text = itemsToText(cleanItems)

    // 繰り返しヘッダー・フッターが本文内に紛れ込んでいる場合も除去
    for (const rep of repeatedHeaders) {
      text = text.replace(rep, '')
    }
    for (const rep of repeatedFooters) {
      text = text.replace(rep, '')
    }

    // ページ末尾に残った孤立した記号・数字行を除去
    text = text
      .split('\n')
      .filter(line => !isPageNumber(line) && line.trim().length > 0)
      .join('\n')

    if (text.trim()) pages.push(text.trim())
  }

  onProgress?.('完了', 100)

  // ヘッダー・フッターの除去件数をタイトルの補足として伝える
  const removedCount = repeatedHeaders.size + repeatedFooters.size
  const subtitle = removedCount > 0
    ? ` （ヘッダー/フッター ${removedCount}種を除去）`
    : ''

  return {
    text: pages.join('\n\n'),
    title: file.name.replace(/\.[^.]+$/, '') + subtitle,
  }
}

// ─── EPUB ─────────────────────────────────────────────────────────────────────

async function parseEpub(file: File): Promise<ParseResult> {
  const JSZip = (await import('jszip')).default
  const buffer = await readAsArrayBuffer(file)
  const zip = await JSZip.loadAsync(buffer)

  const containerXml = await zip.file('META-INF/container.xml')?.async('text')
  if (!containerXml) throw new Error('Invalid EPUB: missing container.xml')

  const opfPath = containerXml.match(/full-path="([^"]+\.opf)"/)?.[1]
  if (!opfPath) throw new Error('Invalid EPUB: missing OPF path')

  const opfXml = await zip.file(opfPath)?.async('text')
  if (!opfXml) throw new Error('Invalid EPUB: missing OPF file')

  const domParser = new DOMParser()
  const opfDoc = domParser.parseFromString(opfXml, 'application/xml')
  const title = opfDoc.querySelector('title')?.textContent || file.name.replace(/\.[^.]+$/, '')
  const opfDir = opfPath.includes('/') ? opfPath.split('/').slice(0, -1).join('/') + '/' : ''

  const spineItems = Array.from(opfDoc.querySelectorAll('spine itemref'))
    .map(el => el.getAttribute('idref') || '')
  const manifest = new Map<string, string>()
  opfDoc.querySelectorAll('manifest item').forEach(el => {
    const id = el.getAttribute('id')
    const href = el.getAttribute('href')
    if (id && href) manifest.set(id, href)
  })

  const texts: string[] = []
  for (const idref of spineItems) {
    const href = manifest.get(idref)
    if (!href) continue
    const content = await zip.file(opfDir + href)?.async('text')
    if (!content) continue
    const doc = domParser.parseFromString(content, 'application/xhtml+xml')
    doc.querySelectorAll('script, style').forEach(el => el.remove())
    const text = doc.body?.textContent || ''
    if (text.trim()) texts.push(text.trim())
  }

  return { text: texts.join('\n\n'), title }
}

// ─── DOCX ─────────────────────────────────────────────────────────────────────

async function parseDocx(file: File): Promise<ParseResult> {
  const mammoth = await import('mammoth')
  const buffer = await readAsArrayBuffer(file)
  const result = await mammoth.extractRawText({ arrayBuffer: buffer })
  return { text: result.value.trim(), title: file.name.replace(/\.[^.]+$/, '') }
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export async function parseFile(
  file: File,
  onProgress?: ProgressCallback
): Promise<ParseResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() as SupportedFormat

  switch (ext) {
    case 'txt':
    case 'rtf':
      return parseTxt(file)
    case 'html':
    case 'htm':
      return parseHtml(file)
    case 'md':
      return parseMd(file)
    case 'pdf':
      return parsePdf(file, onProgress)
    case 'epub':
      return parseEpub(file)
    case 'docx':
      return parseDocx(file)
    default:
      return parseTxt(file)
  }
}

export function getAcceptedFileTypes(): string {
  return '.txt,.html,.htm,.md,.pdf,.epub,.docx,.rtf'
}
