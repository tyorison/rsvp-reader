import { useState, useRef, useCallback } from 'react'
import { parseFile, getAcceptedFileTypes } from '../utils/fileParser'
import { splitJapaneseText, SplitOptions } from '../utils/textSplitter'
import { BookSource } from '../utils/library'

interface TextInputProps {
  onChunksReady: (chunks: string[], title?: string, raw?: string, source?: BookSource) => void
  splitOptions?: SplitOptions
}

const SAMPLE_TEXT = `吾輩は猫である。名前はまだ無い。
どこで生れたかとんと見当がつぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。吾輩はここで始めて人間というものを見た。しかもあとで聞くとそれは書生という人間中で一番獰悪な種族であったそうだ。この書生というのは時々我々を捕えて煮て食うという話である。しかしその当時は何という考もなかったから別段恐しいとも思わなかった。ただ彼の掌に載せられてスーと持ち上げられた時何だかフワフワした感じがあったばかりである。掌の上で少し落ちついて書生の顔を見たのがいわゆる人間というものの見始であろう。この時妙なものだと思った感じが今でも残っている。第一毛をもって装飾されべきはずの顔がつるつるしてまるで薬缶だ。`

export function TextInput({ onChunksReady, splitOptions }: TextInputProps) {
  const [text, setText] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const [progressPct, setProgressPct] = useState(0)
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState<'paste' | 'file'>('paste')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const processText = useCallback((raw: string, title?: string, source: BookSource = 'paste') => {
    const chunks = splitJapaneseText(raw, splitOptions)
    if (chunks.length === 0) {
      setError('テキストを抽出できませんでした。')
      return
    }
    onChunksReady(chunks, title, raw, source)
    setError('')
  }, [onChunksReady, splitOptions])

  const handleFile = useCallback(async (file: File) => {
    setIsLoading(true)
    setProgressMsg('読み込み中...')
    setProgressPct(0)
    setError('')
    try {
      const result = await parseFile(file, (msg, pct) => {
        setProgressMsg(msg)
        setProgressPct(pct)
      })
      const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
      const source: BookSource =
        ['txt', 'html', 'htm', 'md', 'pdf', 'epub', 'docx', 'rtf'].includes(ext)
          ? (ext as BookSource)
          : 'unknown'
      processText(result.text, result.title, source)
    } catch (err) {
      setError(`ファイルの読み込みに失敗しました: ${err instanceof Error ? err.message : '不明なエラー'}`)
    } finally {
      setIsLoading(false)
      setProgressMsg('')
      setProgressPct(0)
    }
  }, [processText])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }, [handleFile])

  const handlePasteSubmit = useCallback(() => {
    if (!text.trim()) return
    processText(text)
  }, [text, processText])

  const loadSample = useCallback(() => {
    setText(SAMPLE_TEXT)
    processText(SAMPLE_TEXT, '吾輩は猫である（夏目漱石）', 'sample')
  }, [processText])

  return (
    <div className="text-input-wrapper">
      <div className="tab-bar">
        <button
          className={`tab-btn ${activeTab === 'paste' ? 'active' : ''}`}
          onClick={() => setActiveTab('paste')}
        >
          テキスト入力
        </button>
        <button
          className={`tab-btn ${activeTab === 'file' ? 'active' : ''}`}
          onClick={() => setActiveTab('file')}
        >
          ファイル読み込み
        </button>
      </div>

      {activeTab === 'paste' && (
        <div className="paste-area">
          <textarea
            className="text-textarea"
            placeholder="ここに読みたいテキストを貼り付けてください..."
            value={text}
            onChange={e => setText(e.target.value)}
            rows={8}
          />
          <div className="paste-actions">
            <button className="action-btn secondary" onClick={loadSample}>
              サンプルテキスト
            </button>
            <button
              className="action-btn primary"
              onClick={handlePasteSubmit}
              disabled={!text.trim()}
            >
              読み始める
            </button>
          </div>
        </div>
      )}

      {activeTab === 'file' && (
        <div className="file-area">
          <div
            className={`drop-zone ${isDragging ? 'dragging' : ''} ${isLoading ? 'loading' : ''}`}
            onDragOver={e => { e.preventDefault(); setIsDragging(true) }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={getAcceptedFileTypes()}
              className="file-input-hidden"
              onChange={e => {
                const file = e.target.files?.[0]
                if (file) handleFile(file)
                e.target.value = ''
              }}
            />
            {isLoading ? (
              <div className="loading-spinner">
                <div className="spinner" />
                <p>{progressMsg || '読み込み中...'}</p>
                {progressPct > 0 && (
                  <div className="progress-bar-wrap">
                    <div className="progress-bar-fill" style={{ width: `${progressPct}%` }} />
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="drop-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <p className="drop-text">ファイルをドロップ、またはクリックして選択</p>
                <div className="supported-formats">
                  {['TXT', 'HTML', 'MD', 'PDF', 'EPUB', 'DOCX', 'RTF'].map(fmt => (
                    <span key={fmt} className="format-badge">{fmt}</span>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {error && <div className="error-message">{error}</div>}
    </div>
  )
}
