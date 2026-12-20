import { CheckCircle2, Download, ExternalLink, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { PROVIDER_PRESETS, testAIConnection } from '../engine/aiClient';
import type { AIConfig, AIProvider } from '../types';

interface AISetupModalProps {
  config: AIConfig;
  onSave: (next: AIConfig) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onReplayTour: () => void;
  onClose: () => void;
}

export function AISetupModal({
  config,
  onSave,
  onExportBackup,
  onImportBackup,
  onReplayTour,
  onClose
}: AISetupModalProps) {
  const [draft, setDraft] = useState<AIConfig>(config);
  const [showMoreProviders, setShowMoreProviders] = useState(
    () => config.provider === 'openai' || config.provider === 'anthropic' || config.provider === 'ollama'
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const preset = PROVIDER_PRESETS[draft.provider];

  const handleSelectProvider = (provider: AIProvider) => {
    const nextPreset = PROVIDER_PRESETS[provider];
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      provider,
      fastModel: nextPreset.fastModel,
      reasoningModel: nextPreset.reasoningModel,
      baseUrl: provider === 'ollama' ? prev.baseUrl || 'http://localhost:11434/v1' : prev.baseUrl
    }));
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testAIConnection(draft);
    setTestResult(res);
    setTesting(false);
    if (res.ok) {
      onSave(draft);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        data-tour-feature="ai-setup-modal"
        className="w-full max-w-lg rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[var(--shadow-popover)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] flex items-center justify-between">
          <div>
            <h3 className="font-serif-book text-lg font-medium">AI Assistant & Library Backup</h3>
            <p className="text-xs text-[var(--ink-secondary)]">
              Bring your own key — saved only on this computer
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-[var(--hover)] text-[var(--ink-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Provider Selector (2 clear free choices up front; advanced providers tucked away) */}
          <div className="space-y-2.5">
            <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)] block">
              Choose Your AI Provider
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['gemini', 'webchat'] as const).map((id) => {
                const active = draft.provider === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectProvider(id)}
                    className={`px-3 py-2.5 rounded-lg text-left text-xs border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--amber-tint)] border-[var(--amber-accent)] text-[var(--ink-primary)] font-medium'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {PROVIDER_PRESETS[id].label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowMoreProviders((v) => !v)}
              className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] underline underline-offset-2 cursor-pointer"
            >
              {showMoreProviders
                ? 'Hide other providers'
                : 'More providers (OpenAI, Claude, Local Ollama)'}
            </button>

            {showMoreProviders ? (
              <div className="grid grid-cols-3 gap-2 pt-1">
                {(['openai', 'anthropic', 'ollama'] as const).map((id) => {
                  const active = draft.provider === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectProvider(id)}
                      className={`px-2.5 py-2 rounded-lg text-left text-[11px] border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--amber-tint)] border-[var(--amber-accent)] text-[var(--ink-primary)] font-medium'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {PROVIDER_PRESETS[id].label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* API Key or Local URL */}
          {draft.provider === 'webchat' ? (
            <div className="px-3.5 py-3 rounded-lg border border-[var(--sage-border)] bg-[var(--sage-tint)]/60 text-xs text-[var(--sage-ink)] leading-relaxed">
              Free Web Chat Mode uses a 1-click Copy & Paste bridge so you can run Story Bible, Continuity, and Plot audits with any free ChatGPT, Claude, or Gemini browser account—no API key needed.
            </div>
          ) : draft.provider === 'ollama' ? (
            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                Local Server URL (Ollama / LM Studio)
              </span>
              <input
                type="text"
                value={draft.baseUrl ?? 'http://localhost:11434/v1'}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="http://localhost:11434/v1"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-meta"
              />
            </label>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">
                  {preset.label} API Key
                </span>
                <a
                  href={preset.helpUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--amber-ink)] hover:underline"
                >
                  <span>{preset.helpLabel}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <input
                type="password"
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder={preset.keyPlaceholder}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-meta"
              />
            </div>
          )}

          {/* Models (hidden for Free Web Chat) */}
          {draft.provider !== 'webchat' ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-[var(--ink-muted)] block mb-1">
                  Fast Model (Story Bible)
                </span>
                <input
                  type="text"
                  value={draft.fastModel}
                  onChange={(e) => setDraft({ ...draft, fastModel: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-mono-meta"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--ink-muted)] block mb-1">
                  Reasoning Model (Continuity & Plot)
                </span>
                <input
                  type="text"
                  value={draft.reasoningModel}
                  onChange={(e) => setDraft({ ...draft, reasoningModel: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-mono-meta"
                />
              </label>
            </div>
          ) : null}

          {/* Test Connection Feedback */}
          {testResult ? (
            <div
              className={`px-3.5 py-2.5 rounded-lg text-xs border flex items-start gap-2 ${
                testResult.ok
                  ? 'bg-[var(--sage-tint)] border-[var(--sage-border)] text-[var(--sage-ink)]'
                  : 'bg-[var(--terra-tint)] border-[var(--terra-border)] text-[var(--terra-ink)]'
              }`}
            >
              {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : null}
              <span>{testResult.message}</span>
            </div>
          ) : null}

          {/* Action Row */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="px-4 py-2 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
            >
              Save Settings
            </button>
            {draft.provider !== 'webchat' ? (
              <button
                type="button"
                disabled={testing || (preset.requiresKey && !draft.apiKey.trim())}
                onClick={() => void handleTest()}
                className="px-3.5 py-2 rounded-md text-xs font-medium border border-[var(--border-strong)] hover:bg-[var(--hover)] disabled:opacity-45 cursor-pointer"
              >
                {testing ? 'Testing…' : 'Test Connection'}
              </button>
            ) : null}
            {draft.apiKey ? (
              <button
                type="button"
                onClick={() => {
                  const cleared = { ...draft, apiKey: '' };
                  setDraft(cleared);
                  onSave(cleared);
                  setTestResult(null);
                }}
                className="px-2.5 py-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
              >
                Clear key
              </button>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] leading-relaxed">
            <span>
              Mechanics, Polish, Scene Cast, Read-Aloud, and .docx work 100% locally without a key.
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onReplayTour();
              }}
              className="text-[var(--amber-ink)] hover:underline shrink-0 cursor-pointer"
            >
              Replay guided tour
            </button>
          </div>

          {/* Library Backup Section */}
          <div className="pt-4 border-t border-[var(--border-hairline)]">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)] mb-2">
              Library Backup (Portable File)
            </h4>
            <p className="text-xs text-[var(--ink-muted)] mb-3">
              Save all manuscripts and Story Bibles to a single backup file, or restore them on another computer.
            </p>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportBackup(file);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Backup (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore Backup</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
