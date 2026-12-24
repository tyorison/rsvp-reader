import { loadDefaultJapaneseParser } from 'budoux'

const parser = loadDefaultJapaneseParser()

const SENTENCE_ENDINGS = /([。！？…\n]+)/g
const PAUSE_CHARS = /([、,，；;]+)/g

// 助詞・助動詞リスト（長いものを先に並べて先行マッチ優先）
const PARTICLES = [
  'から', 'まで', 'より', 'ので', 'のに', 'けど', 'けれど', 'ては', 'では',
  'には', 'への', 'での', 'との', 'ても', 'でも',
  'は', 'が', 'を', 'に', 'で', 'へ', 'と', 'も', 'や', 'か',
]

// BudouXが返した文節を、助詞境界を優先しつつ maxLen 以内に分割する
function splitAtNaturalBoundary(chunk: string, maxLen: number): string[] {
  if (chunk.length <= maxLen) return [chunk]

  // maxLen の手前で助詞が終わる位置を探す（直後で切る）
  const searchEnd = Math.min(chunk.length - 1, maxLen + 2)
  for (let i = Math.min(maxLen, searchEnd); i >= Math.max(1, maxLen - 4); i--) {
    for (const p of PARTICLES) {
      if (chunk.slice(i, i + p.length) === p) {
        const cutAt = i + p.length
        const left = chunk.slice(0, cutAt)
        const rest = chunk.slice(cutAt)
        if (rest.length === 0) return [left]
        return [left, ...splitAtNaturalBoundary(rest, maxLen)]
      }
    }
  }

  // 助詞が見つからなければ機械的に切る
  const left = chunk.slice(0, maxLen)
  const rest = chunk.slice(maxLen)
  return [left, ...splitAtNaturalBoundary(rest, maxLen)]
}

function normalizePunctuation(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/　/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export interface SplitOptions {
  maxChunkLength?: number
  minChunkLength?: number
  mergeShort?: boolean
}

export function splitJapaneseText(text: string, options: SplitOptions = {}): string[] {
  const { maxChunkLength = 5, minChunkLength = 2, mergeShort = true } = options

  const normalized = normalizePunctuation(text)
  if (!normalized) return []

  const sentenceParts = normalized.split(SENTENCE_ENDINGS).filter(Boolean)
  const allChunks: string[] = []

  for (const part of sentenceParts) {
    if (!part.trim()) continue

    if (SENTENCE_ENDINGS.test(part)) {
      SENTENCE_ENDINGS.lastIndex = 0
      if (allChunks.length > 0) {
        allChunks[allChunks.length - 1] += part
      } else {
        allChunks.push(part)
      }
      continue
    }
    SENTENCE_ENDINGS.lastIndex = 0

    if (/^[\s\n]+$/.test(part)) continue

    const subParts = part.split(PAUSE_CHARS).filter(Boolean)
    PAUSE_CHARS.lastIndex = 0

    for (const sub of subParts) {
      if (PAUSE_CHARS.test(sub)) {
        PAUSE_CHARS.lastIndex = 0
        // 読点は直前の文節に付ける（次の文節の末尾に付くと間がずれる）
        if (allChunks.length > 0) {
          allChunks[allChunks.length - 1] += sub
        } else {
          allChunks.push(sub)
        }
        continue
      }
      PAUSE_CHARS.lastIndex = 0

      let budouChunks: string[]
      try {
        budouChunks = parser.parse(sub)
      } catch {
        budouChunks = [sub]
      }

      for (const chunk of budouChunks) {
        // 助詞境界優先で分割
        const split = splitAtNaturalBoundary(chunk, maxChunkLength)
        allChunks.push(...split)
      }
    }
  }

  const filtered = allChunks.filter(c => c.trim().length > 0)
  if (!mergeShort) return filtered

  const merged: string[] = []
  for (const chunk of filtered) {
    const trimmed = chunk.trim()
    if (
      merged.length > 0 &&
      !/[。！？…\n][」』）)】]*$/.test(merged[merged.length - 1]) &&
      trimmed.length < minChunkLength &&
      merged[merged.length - 1].length + trimmed.length <= maxChunkLength
    ) {
      merged[merged.length - 1] += chunk
    } else {
      merged.push(chunk)
    }
  }

  return merged
}

export function getOrpPosition(chunk: string): number {
  const len = chunk.trim().length
  if (len <= 1) return 0
  if (len <= 3) return 1
  if (len <= 6) return Math.floor(len * 0.3)
  return Math.floor(len * 0.25)
}

// 句読点・段落での「間」。基本間隔への倍率（調整はここだけ）
export const PAUSE_MULTIPLIERS = {
  comma: 1.7, // 、，；;
  sentence: 2.4, // 。！？…
  paragraph: 3.4, // 段落の切れ目（改行）
} as const

export function pauseMultiplier(chunk: string): number {
  if (/\n/.test(chunk)) return PAUSE_MULTIPLIERS.paragraph
  // 「。」のように閉じ括弧が後ろに付く場合も文末として扱う
  const core = chunk.trim().replace(/[」』）)】]+$/, '')
  if (/[。！？…]$/.test(core)) return PAUSE_MULTIPLIERS.sentence
  if (/[、,，；;：:]$/.test(core)) return PAUSE_MULTIPLIERS.comma
  return 1
}

const AVG_CHARS_PER_WORD = 3

// 1文節の表示時間（ms）。句読点の間を含む
export function chunkIntervalMs(chunk: string, wpm: number): number {
  const words = Math.max(chunk.trim().length, 1) / AVG_CHARS_PER_WORD
  return ((words / wpm) * 60 * 1000) * pauseMultiplier(chunk)
}

export function estimateReadingTime(chunks: string[], wpm: number): number {
  return chunks.reduce((sum, c) => sum + chunkIntervalMs(c, wpm), 0)
}
