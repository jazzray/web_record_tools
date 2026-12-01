import { useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FolderCheck,
  FolderPlus,
  KeyRound,
  ShieldCheck,
  Terminal,
  Unlink,
  X,
} from 'lucide-react';
import {
  buildMcpSetupSnippet,
  CODING_AGENT_PROFILES,
  isDirectoryPickerSupported,
} from '../lib/exporter';
import { useAppStore } from '../store/useAppStore';
import type {
  AppSettings,
  CodingAgentTarget,
  LocalWhisperModel,
  RecordingPreset,
  SensitivityLevel,
} from '../types';

type SettingsTab = 'agent' | 'api' | 'recording';

function buildExampleCommand(agent: CodingAgentTarget, pathHint: string): string {
  const base = pathHint.trim().replace(/\/+$/, '') || '~/course-notes';
  const sampleDir = `${base}/2026-12-01_react-course`;
  if (agent === 'claude-code') {
    return `claude "請閱讀 ${sampleDir}/session.md 與 ${sampleDir}/frames/ 投影片截圖，整理成結構化課程筆記並存為 ${sampleDir}/notes.md"`;
  }
  if (agent === 'codex') {
    return `codex "請依 AGENTS.md 閱讀 ${sampleDir}/session.md 與 ${sampleDir}/frames/，整理成結構化課程筆記並存為 ${sampleDir}/notes.md"`;
  }
  if (agent === 'cursor') {
    return `@2026-12-01_react-course/session.md @2026-12-01_react-course/frames 請整理成結構化課程筆記並寫入 notes.md`;
  }
  return `請閱讀 \`${sampleDir}/session.md\` 與裡面的 \`${sampleDir}/frames/\` 投影片截圖，整理成結構化課程筆記並存為 \`${sampleDir}/notes.md\`。`;
}

export function SettingsModal() {
  const {
    settings,
    settingsOpen,
    boundExportDir,
    setSettingsOpen,
    updateSettings,
    bindExportFolder,
    unbindExportFolder,
    pushToast,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<SettingsTab>('agent');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKeys, setShowKeys] = useState(false);
  const [copiedExample, setCopiedExample] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);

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
  const selectedProfile =
    CODING_AGENT_PROFILES.find((p) => p.id === draft.preferredCodingAgent) ??
    CODING_AGENT_PROFILES[0];
  const exampleCmd = buildExampleCommand(draft.preferredCodingAgent, draft.agentWorkspacePathHint);
  const mcpSnippet = buildMcpSetupSnippet(draft.preferredCodingAgent, draft.agentWorkspacePathHint);
  const supportsDirPicker = isDirectoryPickerSupported();

  const handleCopyExample = async () => {
    await navigator.clipboard.writeText(exampleCmd);
    setCopiedExample(true);
    pushToast('success', '已複製範例指令');
    setTimeout(() => setCopiedExample(false), 1800);
  };

  const handleCopyMcp = async () => {
    await navigator.clipboard.writeText(mcpSnippet.code);
    setCopiedMcp(true);
    pushToast('success', '已複製 MCP Server 設定');
    setTimeout(() => setCopiedMcp(false), 1800);
  };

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
      <div className="modal-dialog" style={{ maxWidth: 740 }}>
        <div className="modal-header">
          <h2 id="settings-modal-title" className="panel-title">
            Coding Agent 串接、API 金鑰與錄製設定
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setSettingsOpen(false)}
            aria-label="關閉設定"
          >
            <X size={16} />
          </button>
        </div>

        {/* Clean 3-tab Switcher */}
        <div className="studio-tabs" role="tablist">
          <button
            id="settings-tab-agent"
            type="button"
            role="tab"
            aria-selected={activeTab === 'agent'}
            className={`studio-tab ${activeTab === 'agent' ? 'active' : ''}`}
            onClick={() => setActiveTab('agent')}
          >
            <Terminal size={14} />
            Coding Agent 串接
          </button>
          <button
            id="settings-tab-api"
            type="button"
            role="tab"
            aria-selected={activeTab === 'api'}
            className={`studio-tab ${activeTab === 'api' ? 'active' : ''}`}
            onClick={() => setActiveTab('api')}
          >
            <KeyRound size={14} />
            雲端 API 金鑰（選填）
          </button>
          <button
            id="settings-tab-recording"
            type="button"
            role="tab"
            aria-selected={activeTab === 'recording'}
            className={`studio-tab ${activeTab === 'recording' ? 'active' : ''}`}
            onClick={() => setActiveTab('recording')}
          >
            <Cpu size={14} />
            錄製與離線模型
          </button>
        </div>

        <div className="modal-body">
          {/* TAB 1: Coding Agent Integration */}
          {activeTab === 'agent' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '11px 13px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--teal-soft)',
                  border: '1px solid rgba(46, 184, 138, 0.28)',
                  fontSize: 12.5,
                  color: 'var(--text-primary)',
                }}
              >
                <Terminal size={16} style={{ color: 'var(--teal)', flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>串接 Antigravity (agy) / Claude Code / Codex / Cursor 完全不需要填 API Key！</strong>
                  <br />
                  只要在這裡<strong>綁定一個本機課程資料夾</strong>，錄影完成後一鍵匯出 <code>session.md</code> + <code>frames/</code> + <code>AGENTS.md</code>，你的 Coding Agent 就能直接讀取文字與投影片截圖來整理筆記。
                </div>
              </div>

              <section className="settings-section">
                <h3 className="settings-section-title">1. 選擇你平常使用的 Coding Agent</h3>
                <div className="two-col">
                  {CODING_AGENT_PROFILES.map((profile) => {
                    const active = draft.preferredCodingAgent === profile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => setField('preferredCodingAgent', profile.id)}
                        style={{
                          textAlign: 'left',
                          padding: '11px 13px',
                          borderRadius: 'var(--radius-md)',
                          border: active
                            ? '1px solid var(--teal)'
                            : '1px solid var(--border-subtle)',
                          background: active ? 'var(--teal-soft)' : 'var(--bg-input)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: 13.5,
                            color: active ? 'var(--teal)' : 'var(--text-primary)',
                          }}
                        >
                          {profile.name}
                        </span>
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          {profile.tagline}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="settings-section">
                <h3 className="settings-section-title">2. 綁定本機預設匯出資料夾（Chrome / Edge 一次綁定）</h3>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <FolderCheck
                      size={18}
                      style={{ color: boundExportDir ? 'var(--teal)' : 'var(--text-muted)' }}
                    />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>
                        {boundExportDir
                          ? `已綁定本機資料夾：${boundExportDir.name}/`
                          : '尚未綁定預設匯出資料夾'}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {supportsDirPicker
                          ? '綁定後，匯出頁點一下即可直接把課程包寫入此資料夾，不用每次重選。'
                          : '目前瀏覽器不支援直接寫入資料夾，建議使用 Chrome / Edge，或於匯出頁下載 ZIP。'}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      id="btn-bind-export-folder"
                      type="button"
                      className="btn btn-teal btn-sm"
                      disabled={!supportsDirPicker}
                      onClick={() => void bindExportFolder()}
                    >
                      <FolderPlus size={14} />
                      {boundExportDir ? '更換資料夾' : '選擇本機資料夾'}
                    </button>
                    {boundExportDir && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void unbindExportFolder()}
                      >
                        <Unlink size={14} />
                        解除
                      </button>
                    )}
                  </div>
                </div>

                <div className="two-col">
                  <label className="field-group">
                    <span className="field-label">本機路徑前綴（讓產生的 Agent 指令路徑完全精準）</span>
                    <input
                      className="input mono"
                      type="text"
                      placeholder="~/course-notes"
                      value={draft.agentWorkspacePathHint}
                      onChange={(e) => setField('agentWorkspacePathHint', e.target.value)}
                    />
                  </label>

                  <div className="toggle-row" style={{ alignSelf: 'end' }}>
                    <div className="toggle-info">
                      <span className="toggle-title">匯出時自動附上 AGENTS.md</span>
                      <span className="toggle-sub">讓 Agent 自動讀懂 session.md 與 frames/</span>
                    </div>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={draft.autoIncludeAgentGuide}
                        onChange={(e) => setField('autoIncludeAgentGuide', e.target.checked)}
                      />
                      <span className="switch-slider" />
                    </label>
                  </div>
                </div>
              </section>

              <section className="settings-section">
                <h3 className="settings-section-title">
                  3. {selectedProfile.name} 使用流程預覽
                </h3>
                <ol
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  {selectedProfile.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>

                <div className="field-group" style={{ marginTop: 4 }}>
                  <div className="field-label">
                    <span>匯出後給 {selectedProfile.shortName} 的指令範例</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void handleCopyExample()}
                    >
                      {copiedExample ? <Check size={12} /> : <Copy size={12} />}
                      {copiedExample ? '已複製' : '複製範例'}
                    </button>
                  </div>
                  <pre className="code-preview">{exampleCmd}</pre>
                </div>
              </section>

              <section className="settings-section">
                <h3 className="settings-section-title">
                  4. 本機 MCP Server 自動串接（免手動貼路徑，支援跨堂課搜尋與自動寫回筆記）
                </h3>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  本專案內建 <code>mcp/server.mjs</code>，提供 5 個 MCP 工具：
                  <code>list_sessions</code>、<code>get_session</code>（支援 <code>latest</code>）、
                  <code>search_sessions</code>、<code>get_session_frames</code>（直接回傳投影片圖片）、
                  <code>save_session_notes</code>。註冊後即可直接對 Agent 說：「<em>{mcpSnippet.sampleAsk}</em>」。
                </div>

                <div className="field-group">
                  <div className="field-label">
                    <span>{mcpSnippet.title}</span>
                    <button
                      type="button"
                      className="btn btn-teal btn-sm"
                      onClick={() => void handleCopyMcp()}
                    >
                      {copiedMcp ? <Check size={12} /> : <Copy size={12} />}
                      {copiedMcp ? '已複製 MCP 設定' : '複製 MCP 設定'}
                    </button>
                  </div>
                  <pre className="code-preview">{mcpSnippet.code}</pre>
                </div>
              </section>
            </>
          )}

          {/* TAB 2: Cloud API Keys (Optional, for in-browser transcription & summary) */}
          {activeTab === 'api' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <div style={{ display: 'flex', gap: 10 }}>
                  <ShieldCheck size={16} style={{ color: 'var(--teal)', flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong style={{ color: 'var(--text-primary)' }}>這些金鑰皆為選填：</strong>
                    僅在你希望<strong>直接在網頁內</strong>使用雲端轉錄或一鍵生成摘要時才需填寫；若使用「瀏覽器離線 Whisper + 匯出給 Coding Agent」，這裡可全部留空。金鑰僅存於本機瀏覽器 <code>localStorage</code>。
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={() => setShowKeys((v) => !v)}
                >
                  {showKeys ? <EyeOff size={14} /> : <Eye size={14} />}
                  {showKeys ? '隱藏' : '顯示'}
                </button>
              </div>

              <section className="settings-section">
                <h3 className="settings-section-title">語音轉錄 & 網頁內 AI 摘要（BYOK）</h3>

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
                    <span className="field-label">Anthropic Claude API Key（網頁內直接摘要）</span>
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
            </>
          )}

          {/* TAB 3: Recording Defaults & Local Offline Models */}
          {activeTab === 'recording' && (
            <>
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

              <section className="settings-section">
                <h3 className="settings-section-title">本機離線模型（免 API Key）</h3>
                <div className="two-col">
                  <label className="field-group">
                    <span className="field-label">瀏覽器離線 Whisper 模型</span>
                    <select
                      className="select mono"
                      value={draft.localWhisperModel}
                      onChange={(e) =>
                        setField('localWhisperModel', e.target.value as LocalWhisperModel)
                      }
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

              <section className="settings-section">
                <h3 className="settings-section-title">自訂 AI 摘要 Prompt 模板</h3>
                <textarea
                  className="textarea"
                  placeholder="輸入你專屬的課程筆記或會議摘要要求（當在摘要頁選擇「自訂 Prompt 模板」時會套用此內容）..."
                  value={draft.customSummaryPrompt}
                  onChange={(e) => setField('customSummaryPrompt', e.target.value)}
                />
              </section>
            </>
          )}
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
