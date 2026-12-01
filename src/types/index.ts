export type SessionType = 'course' | 'meeting';

export type RecordingPreset = 'course-720p' | 'hd-1080p' | 'audio-slides';

export type SensitivityLevel = 'low' | 'medium' | 'high';

export type TranscriptionProvider =
  | 'groq'
  | 'openai'
  | 'gemini'
  | 'local-whisper';

export type LocalWhisperModel =
  | 'onnx-community/whisper-tiny'
  | 'onnx-community/whisper-base'
  | 'onnx-community/whisper-small';

export type SummaryProvider = 'openai' | 'anthropic' | 'gemini' | 'ollama';

export type SummaryTemplateId = 'course-notes' | 'meeting-minutes' | 'code-cheatsheet' | 'tldr' | 'custom';

export type CodingAgentTarget = 'antigravity' | 'claude-code' | 'codex' | 'cursor';

export interface SessionRecord {
  id: string;
  title: string;
  type: SessionType;
  createdAt: number;
  updatedAt: number;
  durationSec: number;
  preset: RecordingPreset;
  videoMimeType: string;
  audioMimeType: string;
  videoSizeBytes: number;
  audioSizeBytes: number;
  hasVideo: boolean;
  hasAudio: boolean;
  storageMode: 'opfs' | 'idb';
  videoFileName: string;
  audioFileName: string;
  language: string;
  tags: string[];
  hasTranscript: boolean;
  hasSummary: boolean;
  keyframeCount: number;
  bookmarkCount: number;
}

export interface KeyframeRecord {
  id: string;
  sessionId: string;
  timestampSec: number;
  source: 'auto-slide' | 'manual' | 'bookmark' | 'imported';
  label: string;
  diffScore: number;
  mimeType: string;
  blob: Blob;
  width: number;
  height: number;
}

export interface BookmarkRecord {
  id: string;
  sessionId: string;
  timestampSec: number;
  note: string;
  keyframeId?: string;
  createdAt: number;
}

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
}

export interface TranscriptRecord {
  sessionId: string;
  provider: string;
  language: string;
  updatedAt: number;
  segments: TranscriptSegment[];
}

export interface SummaryRecord {
  id: string;
  sessionId: string;
  templateId: SummaryTemplateId;
  provider: SummaryProvider;
  model: string;
  content: string;
  createdAt: number;
}

export interface AppSettings {
  // Coding Agent integration (no API key required)
  preferredCodingAgent: CodingAgentTarget;
  agentWorkspacePathHint: string;
  autoIncludeAgentGuide: boolean;

  // Recording defaults
  defaultPreset: RecordingPreset;
  defaultSessionType: SessionType;
  defaultLanguage: string; // 'zh' | 'en' | 'auto'
  autoCaptureSlides: boolean;
  slideSensitivity: SensitivityLevel;
  includeMicByDefault: boolean;

  // Transcription BYOK keys (stored only in localStorage)
  groqApiKey: string;
  groqModel: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiTranscribeModel: string;
  openaiChatModel: string;
  geminiApiKey: string;
  geminiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  localWhisperModel: LocalWhisperModel;

  // Custom prompt
  customSummaryPrompt: string;
}

export interface UnfinishedRecordingInfo {
  sessionId: string;
  title: string;
  type: SessionType;
  startedAt: number;
  videoFileName: string;
  audioFileName: string;
  videoSizeBytes: number;
  audioSizeBytes: number;
  hasVideo: boolean;
}

export interface ExportOptions {
  includeSessionMd: boolean;
  includeAgentGuide: boolean;
  includePromptTemplate: boolean;
  includeSummaryMd: boolean;
  includeSubtitlesVtt: boolean;
  includeMetadataJson: boolean;
  includeFrames: boolean;
  includeAudio: boolean;
  includeVideo: boolean;
  summaryTemplateId: SummaryTemplateId;
}

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  text: string;
}
