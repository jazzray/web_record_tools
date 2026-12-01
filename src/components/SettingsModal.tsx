import { useState } from 'react';
import { Eye, EyeOff, ShieldCheck, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { AppSettings, LocalWhisperModel, RecordingPreset, SensitivityLevel } from '../types';

export function SettingsModal() {
  const { settings, settingsOpen, setSettingsOpen, updateSettings, pushToast } = useAppStore();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKeys, setShowKeys] = useState(false);

  if (!settingsOpen) return null;

  const setField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
    updateSettings(draft);
    setSettingsOpen(false);
    pushToast('success', '設定已儲存至本機瀏覽器');
  };

  const inputType = showKeys ? 'text' : 'password';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettingsOpen(false);
      }}
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <h2 id="settings-modal-title" className="panel-title">
            API 金鑰與錄製設定
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowKeys((v) => !v)}
            >
              {showKeys ? <EyeOff size={14} /> : <Eye size={14} />}
              {showKeys ? '隱藏金鑰' : '顯示金鑰'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSettingsOpen(false)}
              aria-label="關閉設定"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--teal-soft)',
              border: '1px solid rgba(46, 184, 138, 0.25)',
              fontSize: 12.5,
              color: 'var(--text-primary)',
            }}
          >
            <ShieldCheck size={16} style={{ color: 'var(--teal)', flexShrink: 0, marginTop: 2 }} />
            <div>
              所有 API Key <strong>僅保存在你自己的瀏覽器 localStorage</strong>，呼叫 API 時由瀏覽器直接連線至你選定的供應商（Groq / OpenAI / Gemini / Anthropic / 本機 Ollama），完全不經過任何中繼伺服器。
            </div>
          </div>

          {/* Recording Defaults */}
          <section className="settings-section">
            <h3 className="settings-section-title">錄製預設偏好</h3>
            <div className="two-col">
              <label className="field-group">
                <span className="field-label">預設錄影畫質模式</span>
                <select
                  className="select"
                  value={draft.defaultPreset}
                  onChange={(e) => setField('defaultPreset', e.target.value as RecordingPreset)}
                >
                  <option value="course-720p">課程／投影片模式（720p @ 15fps，推薦）</option>
                  <option value="hd-1080p">高畫質動態模式（1080p @ 30fps）</option>
                  <option value="audio-slides">純音訊＋定時投影片截圖（最省空間）</option>
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">自動截圖偵測靈敏度</span>
                <select
                  className="select"
                  value={draft.slideSensitivity}
                  onChange={(e) => setField('slideSensitivity', e.target.value as SensitivityLevel)}
                >
                  <option value="low">低（僅大幅翻頁時截圖）</option>
                  <option value="medium">中（投影片與視窗切換，推薦）</option>
                  <option value="high">高（連程式碼捲動亦擷取）</option>
                </select>
              </label>
            </div>
          </section>

          {/* Transcription & LLM API Keys */}
          <section className="settings-section">
            <h3 className="settings-section-title">雲端語音轉錄 & LLM（BYOK）</h3>

            <div className="two-col">
              <label className="field-group">
                <span className="field-label">Groq API Key（極速 Whisper 轉錄推薦）</span>
                <input
                  className="input mono"
                  type={inputType}
                  placeholder="gsk_..."
                  value={draft.groqApiKey}
                  onChange={(e) => setField('groqApiKey', e.target.value)}
                />
              </label>
              <label className="field-group">
                <span className="field-label">Groq Whisper 模型</span>
                <input
                  className="input mono"
                  type="text"
                  value={draft.groqModel}
                  onChange={(e) => setField('groqModel', e.target.value)}
                />
              </label>
            </div>

            <div className="two-col">
              <label className="field-group">
                <span className="field-label">OpenAI API Key（轉錄＋摘要）</span>
                <input
                  className="input mono"
                  type={inputType}
                  placeholder="sk-..."
                  value={draft.openaiApiKey}
                  onChange={(e) => setField('openaiApiKey', e.target.value)}
                />
              </label>
              <label className="field-group">
                <span className="field-label">OpenAI 相容 Base URL</span>
                <input
                  className="input mono"
                  type="text"
                  value={draft.openaiBaseUrl}
                  onChange={(e) => setField('openaiBaseUrl', e.target.value)}
                />
              </label>
            </div>

            <div className="two-col">
              <label className="field-group">
                <span className="field-label">OpenAI 轉錄模型</span>
                <input
                  className="input mono"
                  type="text"
                  value={draft.openaiTranscribeModel}
                  onChange={(e) => setField('openaiTranscribeModel', e.target.value)}
                />
              </label>
              <label className="field-group">
                <span className="field-label">OpenAI 摘要模型</span>
                <input
                  className="input mono"
                  type="text"
                  value={draft.openaiChatModel}
                  onChange={(e) => setField('openaiChatModel', e.target.value)}
                />
              </label>
            </div>

            <div className="two-col">
              <label className="field-group">
                <span className="field-label">Google Gemini API Key（轉錄＋多模態含圖摘要）</span>
                <input
                  className="input mono"
                  type={inputType}
                  placeholder="AIza..."
                  value={draft.geminiApiKey}
                  onChange={(e) => setField('geminiApiKey', e.target.value)}
                />
              </label>
              <label className="field-group">
                <span className="field-label">Gemini 模型</span>
                <input
                  className="input mono"
                  type="text"
                  value={draft.geminiModel}
                  onChange={(e) => setField('geminiModel', e.target.value)}
                />
              </label>
            </div>

            <div className="two-col">
              <label className="field-group">
                <span className="field-label">Anthropic Claude API Key（摘要）</span>
                <input
                  className="input mono"
                  type={inputType}
                  placeholder="sk-ant-..."
                  value={draft.anthropicApiKey}
                  onChange={(e) => setField('anthropicApiKey', e.target.value)}
                />
              </label>
              <label className="field-group">
                <span className="field-label">Claude 模型</span>
                <input
                  className="input mono"
                  type="text"
                  value={draft.anthropicModel}
                  onChange={(e) => setField('anthropicModel', e.target.value)}
                />
              </label>
            </div>
          </section>

          {/* Local Offline Models */}
          <section className="settings-section">
            <h3 className="settings-section-title">本機離線模型（免 API Key）</h3>
            <div className="two-col">
              <label className="field-group">
                <span className="field-label">瀏覽器離線 Whisper 模型</span>
                <select
                  className="select mono"
                  value={draft.localWhisperModel}
                  onChange={(e) => setField('localWhisperModel', e.target.value as LocalWhisperModel)}
                >
                  <option value="onnx-community/whisper-tiny">whisper-tiny（最快，~40MB）</option>
                  <option value="onnx-community/whisper-base">whisper-base（平衡，~75MB）</option>
                  <option value="onnx-community/whisper-small">whisper-small（中文較準，~250MB）</option>
                </select>
              </label>
              <label className="field-group">
                <span className="field-label">本機 Ollama 模型（摘要）</span>
                <input
                  className="input mono"
                  type="text"
                  placeholder="qwen2.5:7b"
                  value={draft.ollamaModel}
                  onChange={(e) => setField('ollamaModel', e.target.value)}
                />
              </label>
            </div>
            <label className="field-group">
              <span className="field-label">Ollama 本機端點（需開啟 OLLAMA_ORIGINS="*"）</span>
              <input
                className="input mono"
                type="text"
                value={draft.ollamaBaseUrl}
                onChange={(e) => setField('ollamaBaseUrl', e.target.value)}
              />
            </label>
          </section>

          {/* Custom Summary Prompt */}
          <section className="settings-section">
            <h3 className="settings-section-title">自訂 AI 摘要 Prompt 模板</h3>
            <textarea
              className="textarea"
              placeholder="輸入你專屬的課程筆記或會議摘要要求（當在摘要頁選擇「自訂 Prompt 模板」時會套用此內容）..."
              value={draft.customSummaryPrompt}
              onChange={(e) => setField('customSummaryPrompt', e.target.value)}
            />
          </section>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSettingsOpen(false)}
          >
            取消
          </button>
          <button
            id="btn-save-settings"
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
          >
            儲存設定
          </button>
        </div>
      </div>
    </div>
  );
}
