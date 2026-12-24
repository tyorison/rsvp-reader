interface SettingsProps {
  fontSize: number
  onFontSizeChange: (v: number) => void
  maxChunkLength: number
  onMaxChunkLengthChange: (v: number) => void
  theme: 'dark' | 'light'
  onThemeChange: (t: 'dark' | 'light') => void
  showContext: boolean
  onShowContextChange: (v: boolean) => void
  onClose?: () => void
}

export function Settings({
  fontSize,
  onFontSizeChange,
  maxChunkLength,
  onMaxChunkLengthChange,
  theme,
  onThemeChange,
  showContext,
  onShowContextChange,
  onClose,
}: SettingsProps) {
  return (
    <div className="settings-panel">
      <div className="settings-header">
        <h3 className="settings-title">設定</h3>
        {onClose && (
          <button className="settings-close-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}
      </div>

      <div className="setting-row">
        <label className="setting-label">
          フォントサイズ
          <span className="setting-value">{fontSize}px</span>
        </label>
        <div className="setting-stepper">
          <button className="stepper-btn" onClick={() => onFontSizeChange(Math.max(24, fontSize - 4))}>−</button>
          <input
            type="range"
            min="24"
            max="96"
            step="4"
            value={fontSize}
            onChange={e => onFontSizeChange(Number(e.target.value))}
            className="setting-slider"
          />
          <button className="stepper-btn" onClick={() => onFontSizeChange(Math.min(96, fontSize + 4))}>＋</button>
        </div>
      </div>

      <div className="setting-row">
        <label className="setting-label">
          最大文節長
          <span className="setting-value">{maxChunkLength}文字</span>
        </label>
        <div className="setting-stepper">
          <button className="stepper-btn" onClick={() => onMaxChunkLengthChange(Math.max(3, maxChunkLength - 1))}>−</button>
          <input
            type="range"
            min="3"
            max="16"
            step="1"
            value={maxChunkLength}
            onChange={e => onMaxChunkLengthChange(Number(e.target.value))}
            className="setting-slider"
          />
          <button className="stepper-btn" onClick={() => onMaxChunkLengthChange(Math.min(16, maxChunkLength + 1))}>＋</button>
        </div>
        <p className="setting-hint">小さいほど細かく分割されます</p>
      </div>

      <div className="setting-row setting-row-inline">
        <label className="setting-label">前後の文節を表示</label>
        <button
          className={`toggle-btn ${showContext ? 'on' : 'off'}`}
          onClick={() => onShowContextChange(!showContext)}
        >
          <span className="toggle-knob" />
        </button>
      </div>

      <div className="setting-row">
        <label className="setting-label">テーマ</label>
        <div className="theme-toggle">
          <button
            className={`theme-btn ${theme === 'dark' ? 'active' : ''}`}
            onClick={() => onThemeChange('dark')}
          >
            ダーク
          </button>
          <button
            className={`theme-btn ${theme === 'light' ? 'active' : ''}`}
            onClick={() => onThemeChange('light')}
          >
            ライト
          </button>
        </div>
      </div>

      <div className="keyboard-shortcuts">
        <h4>キーボードショートカット</h4>
        <table>
          <tbody>
            <tr><td><kbd>Space</kbd></td><td>再生 / 一時停止</td></tr>
            <tr><td><kbd>←</kbd></td><td>前の文節</td></tr>
            <tr><td><kbd>Shift</kbd>+<kbd>←</kbd></td><td>少し戻る（前の文の頭へ）</td></tr>
            <tr><td><kbd>↑</kbd> / <kbd>↓</kbd></td><td>速度を上げる / 下げる</td></tr>
            <tr><td><kbd>→</kbd></td><td>次の文節</td></tr>
            <tr><td><kbd>R</kbd></td><td>最初から</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
