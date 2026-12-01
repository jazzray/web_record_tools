import { useMemo, useState } from 'react';
import { marked } from 'marked';
import { Check, Copy, Image, Sparkles } from 'lucide-react';
import { db } from '../lib/db';
import { formatDateTime, generateId } from '../lib/format';
import {
  buildCopyablePromptPackage,
  generateSummaryWithLLM,
  SUMMARY_TEMPLATES,
} from '../lib/summary';
import { useAppStore } from '../store/useAppStore';
import type {
  BookmarkRecord,
  KeyframeRecord,
  SessionRecord,
  SummaryProvider,
  SummaryRecord,
  SummaryTemplateId,
  TranscriptSegment,
} from '../types';

interface Props {
  session: SessionRecord;
  segments: TranscriptSegment[];
  bookmarks: BookmarkRecord[];
  keyframes: KeyframeRecord[];
  summaries: SummaryRecord[];
  onSummaryCreated: (summary: SummaryRecord) => Promise<void>;
}

function sanitizeHtmlBasic(html: string): string {
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

export function SummaryPanel({
  session,
  segments,
  bookmarks,
  keyframes,
  summaries,
  onSummaryCreated,
}: Props) {
  const { settings, setSettingsOpen, pushToast } = useAppStore();

  const [templateId, setTemplateId] = useState<SummaryTemplateId>(
    session.type === 'meeting' ? 'meeting-minutes' : 'course-notes'
  );
  const [provider, setProvider] = useState<SummaryProvider>(() => {
    if (settings.geminiApiKey) return 'gemini';
    if (settings.openaiApiKey) return 'openai';
    if (settings.anthropicApiKey) return 'anthropic';
    return 'ollama';
  });
  const [includeFrames, setIncludeFrames] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedSummaryId, setSelectedSummaryId] = useState<string | null>(
    summaries[0]?.id ?? null
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const activeSummary = useMemo(() => {
    if (summaries.length === 0) return null;
    return summaries.find((s) => s.id === selectedSummaryId) ?? summaries[0];
  }, [summaries, selectedSummaryId]);

  const renderedHtml = useMemo(() => {
    if (!activeSummary) return '';
    const raw = marked.parse(activeSummary.content, { async: false });
    return sanitizeHtmlBasic(String(raw));
  }, [activeSummary]);

  const handleGenerate = async () => {
    if (segments.length === 0 && bookmarks.length === 0 && keyframes.length === 0) {
      pushToast('warning', '建議先到「逐字稿」分頁完成轉錄，再生成高品質 AI 摘要。');
      return;
    }

    setIsGenerating(true);
    try {
      const { content, model } = await generateSummaryWithLLM({
        provider,
        templateId,
        session,
        segments,
        bookmarks,
        keyframes,
        includeKeyframesForGemini: provider === 'gemini' && includeFrames,
        settings,
      });

      const record: SummaryRecord = {
        id: generateId('sum'),
        sessionId: session.id,
        templateId,
        provider,
        model,
        content,
        createdAt: Date.now(),
      };
      await db.summaries.put(record);
      await onSummaryCreated(record);
      setSelectedSummaryId(record.id);
      pushToast('success', 'AI 摘要生成完成！');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast('error', msg);
      if (msg.includes('API Key')) {
        setSettingsOpen(true);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyPromptPackage = async () => {
    const pkg = buildCopyablePromptPackage(
      session,
      segments,
      bookmarks,
      keyframes,
      templateId,
      settings
    );
    await navigator.clipboard.writeText(pkg);
    setCopiedPrompt(true);
    pushToast('success', '已複製完整 Prompt + 逐字稿，可直接貼到 ChatGPT / Claude / Gemini 網頁版！');
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleCopySummary = async () => {
    if (!activeSummary) return;
    await navigator.clipboard.writeText(activeSummary.content);
    setCopiedSummary(true);
    pushToast('success', '已複製 Markdown 摘要');
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const activeTemplate = SUMMARY_TEMPLATES.find((t) => t.id === templateId);

  return (
    <div className="studio-pane">
      {/* Summary Generator Controls */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: 12,
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div className="two-col">
          <label className="field-group">
            <span className="field-label">摘要模板</span>
            <select
              className="select"
              value={templateId}
              disabled={isGenerating}
              onChange={(e) => setTemplateId(e.target.value as SummaryTemplateId)}
            >
              {SUMMARY_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field-group">
            <span className="field-label">LLM 供應商（BYOK / 本機）</span>
            <select
              className="select"
              value={provider}
              disabled={isGenerating}
              onChange={(e) => setProvider(e.target.value as SummaryProvider)}
            >
              <option value="gemini">Google Gemini（支援附帶投影片截圖）</option>
              <option value="openai">OpenAI / 相容端點</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="ollama">本機 Ollama（完全離線）</option>
            </select>
          </label>
        </div>

        {activeTemplate && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {activeTemplate.description}
          </div>
        )}

        {provider === 'gemini' && keyframes.length > 0 && (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              fontSize: 12.5,
              color: 'var(--amber)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={includeFrames}
              onChange={(e) => setIncludeFrames(e.target.checked)}
              style={{ accentColor: 'var(--amber)' }}
            />
            <Image size={13} />
            一併傳送關鍵投影片截圖給 Gemini 進行多模態畫面理解（最多取樣 12 張）
          </label>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            id="btn-generate-summary"
            type="button"
            className="btn btn-primary"
            disabled={isGenerating}
            onClick={() => void handleGenerate()}
          >
            <Sparkles size={15} />
            {isGenerating ? 'AI 生成摘要中...' : '一鍵生成摘要'}
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => void handleCopyPromptPackage()}
          >
            {copiedPrompt ? <Check size={14} /> : <Copy size={14} />}
            {copiedPrompt ? '已複製 Prompt' : '複製 Prompt + 逐字稿（免 Key 貼網頁 LLM）'}
          </button>
        </div>
      </div>

      {/* History Switcher + Rendered Summary */}
      {summaries.length > 0 && activeSummary ? (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <select
              className="select"
              style={{ maxWidth: 290 }}
              value={activeSummary.id}
              onChange={(e) => setSelectedSummaryId(e.target.value)}
            >
              {summaries.map((s) => {
                const tplName =
                  SUMMARY_TEMPLATES.find((t) => t.id === s.templateId)?.name ?? s.templateId;
                return (
                  <option key={s.id} value={s.id}>
                    {tplName} · {s.model} ({formatDateTime(s.createdAt)})
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleCopySummary()}
            >
              {copiedSummary ? <Check size={13} /> : <Copy size={13} />}
              {copiedSummary ? '已複製' : '複製 Markdown'}
            </button>
          </div>

          <div
            className="markdown-body"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        </>
      ) : (
        <div className="feed-empty" style={{ padding: '40px 16px' }}>
          尚未在網頁內生成摘要。你可以使用上方的「一鍵生成摘要」（支援 Gemini 多模態含投影片圖片、OpenAI、Claude、本機 Ollama），或點擊「複製 Prompt + 逐字稿」直接貼進你慣用的 LLM 網頁版。
        </div>
      )}
    </div>
  );
}
