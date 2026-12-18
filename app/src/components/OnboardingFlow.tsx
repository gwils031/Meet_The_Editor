import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileUp,
  KeyRound,
  Moon,
  ShieldCheck,
  Sun
} from 'lucide-react';
import { useRef, useState } from 'react';
import { PROVIDER_PRESETS, testAIConnection } from '../engine/aiClient';
import { SUPPORTED_IMPORT_ACCEPT } from '../engine/manuscriptImport';
import type { AIConfig, AIProvider } from '../types';

interface OnboardingFlowProps {
  initialConfig: AIConfig;
  isDark: boolean;
  onToggleTheme: () => void;
  onComplete: (config: AIConfig, skippedAI: boolean) => void;
  onImportFirstDocx: (file: File, config: AIConfig) => void;
}

const PROVIDER_STEPS: Record<AIProvider, string[]> = {
  gemini: [
    'Open Google AI Studio using the link above and sign in with any Google account (no credit card required).',
    'Click “Create API Key” and copy the key (starts with AIza…).',
    'Paste it below — Folio uses the free-tier gemini-4-hydrogen model automatically.'
  ],
  webchat: [
    'No API key or billing needed — works with any free ChatGPT, Claude, or Gemini web account.',
    'When you click an AI audit in Folio, it copies a ready-made prompt for you to paste into your free chat.',
    'Paste the reply back into Folio and your Story Bible, Continuity, or Plot Board updates automatically.'
  ],
  openai: [
    'Open the OpenAI API Keys page using the link above and sign in.',
    'Click “Create new secret key” and copy the key (starts with sk-…).',
    'Paste it below — Folio uses gpt-4o-mini for Story Bible scans and gpt-4o for continuity.'
  ],
  anthropic: [
    'Open the Anthropic Console API Keys page using the link above and sign in.',
    'Click “Create Key” and copy the key (starts with sk-ant-…).',
    'Paste it below — Folio uses Claude Haiku and Sonnet for deep editorial checks.'
  ],
  ollama: [
    'Install and run Ollama (or LM Studio) locally on your computer.',
    'Make sure a model like llama3.1 is pulled and running.',
    'Confirm the local server URL below — no API key or internet required.'
  ]
};

export function OnboardingFlow({
  initialConfig,
  isDark,
  onToggleTheme,
  onComplete,
  onImportFirstDocx
}: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<AIConfig>(initialConfig);
  const [showMoreProviders, setShowMoreProviders] = useState(
    () =>
      initialConfig.provider === 'openai' ||
      initialConfig.provider === 'anthropic' ||
      initialConfig.provider === 'ollama'
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const handleVerifyAndContinue = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testAIConnection(draft);
    setTestResult(res);
    setTesting(false);
    if (res.ok) {
      window.setTimeout(() => setStep(3), 550);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportFirstDocx(file, draft);
          e.target.value = '';
        }}
      />

      {/* Quiet Top Bar */}
      <header className="h-14 px-6 md:px-12 flex items-center justify-between border-b border-[var(--border-hairline)]">
        <div className="flex items-baseline gap-3">
          <span className="font-serif-book text-xl font-medium tracking-tight">Folio</span>
          <span className="text-xs text-[var(--ink-muted)]">Initial Setup</span>
        </div>

        <div className="flex items-center gap-3">
          {/* Minimal 3-step progress indicator */}
          <div className="flex items-center gap-1.5" aria-label={`Step ${step} of 3`}>
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className={`h-1.5 rounded-full transition-all ${
                  n === step
                    ? 'w-6 bg-[var(--ink-primary)]'
                    : n < step
                      ? 'w-2.5 bg-[var(--sage-accent)]'
                      : 'w-2.5 bg-[var(--border-strong)]'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? 'Switch to Daylight Parchment' : 'Switch to Late-Night Study'}
            className="p-2 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Centered Editorial Setup Sheet */}
      <main className="flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-xl">
          {/* STEP 1: WELCOME */}
          {step === 1 ? (
            <div className="space-y-8">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--amber-ink)] font-medium mb-2">
                  Step 1 of 3 · Welcome
                </p>
                <h1 className="font-serif-book text-4xl font-normal tracking-tight leading-tight">
                  A quiet desk for writing and revising your novel.
                </h1>
                <p className="text-sm text-[var(--ink-secondary)] mt-3 leading-relaxed">
                  Before you begin, let’s connect your personal AI key so Folio can scan your Story Bible, spot cross-chapter continuity slips, and map plot threads.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-hairline)]">
                <div className="py-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)] mb-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--sage-ink)]" />
                    <span>Works offline out of the box</span>
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                    Distraction-free writing, Scene Cast, Mechanics & Polish checks, Read-Aloud proofing, and Word (.docx) import & export.
                  </p>
                </div>
                <div className="py-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)] mb-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--amber-ink)]" />
                    <span>Unlocked with your AI key</span>
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                    Auto-built Story Bible quotes, cross-chapter contradiction detection, and Chekhov’s Gun plot-thread tracking.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => onComplete(draft, true)}
                  className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  Skip for now — write offline
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
                >
                  <span>Connect AI Key</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : null}

          {/* STEP 2: CONNECT AI KEY / PROVIDER */}
          {step === 2 ? (
            <div className="space-y-6">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--amber-ink)] font-medium mb-2">
                  Step 2 of 3 · AI Connection
                </p>
                <h1 className="font-serif-book text-3xl font-normal tracking-tight">
                  Connect your AI provider
                </h1>
                <p className="text-xs text-[var(--ink-secondary)] mt-1.5 leading-relaxed">
                  Choose whichever provider you already use. Your key is stored only on this computer.
                </p>
              </div>

              {/* Provider Cards (2 clear free choices; advanced providers tucked away) */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  {(['gemini', 'webchat'] as const).map((id) => {
                    const active = draft.provider === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectProvider(id)}
                        className={`px-3.5 py-2.5 rounded-lg text-left text-xs border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--amber-tint)] border-[var(--amber-accent)] text-[var(--ink-primary)] font-medium'
                            : 'bg-[var(--bg-card)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span>{PROVIDER_PRESETS[id].label}</span>
                          {id === 'gemini' ? (
                            <span className="text-[10px] text-[var(--amber-ink)]">Free · Auto</span>
                          ) : (
                            <span className="text-[10px] text-[var(--sage-ink)]">No key</span>
                          )}
                        </div>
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
                  <div className="grid grid-cols-3 gap-2">
                    {(['openai', 'anthropic', 'ollama'] as const).map((id) => {
                      const active = draft.provider === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleSelectProvider(id)}
                          className={`px-3 py-2 rounded-lg text-left text-[11px] border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--amber-tint)] border-[var(--amber-accent)] text-[var(--ink-primary)] font-medium'
                              : 'bg-[var(--bg-card)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          {PROVIDER_PRESETS[id].label}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* Guided 3-step instructions for chosen provider */}
              <div className="p-4 rounded-lg bg-[var(--bg-sidebar)]/70 border border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                    Quick setup
                  </span>
                  <a
                    href={preset.helpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--amber-ink)] hover:underline"
                  >
                    <span>{preset.helpLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-xs text-[var(--ink-secondary)] leading-relaxed">
                  {PROVIDER_STEPS[draft.provider].map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ol>
              </div>

              {/* Token / Endpoint Input */}
              {draft.provider === 'webchat' ? (
                <div className="px-3.5 py-3 rounded-lg border border-[var(--sage-border)] bg-[var(--sage-tint)]/60 text-xs text-[var(--sage-ink)]">
                  Ready to use — no API key needed! You can switch to an automatic key anytime in AI Setup.
                </div>
              ) : draft.provider === 'ollama' ? (
                <label className="block">
                  <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                    Local Server URL
                  </span>
                  <input
                    type="text"
                    value={draft.baseUrl ?? 'http://localhost:11434/v1'}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                    placeholder="http://localhost:11434/v1"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] text-xs font-mono-meta focus:outline-none focus:border-[var(--ink-primary)]"
                  />
                </label>
              ) : (
                <label className="block">
                  <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                    Paste your {preset.label} API Key
                  </span>
                  <input
                    type="password"
                    value={draft.apiKey}
                    onChange={(e) => {
                      setDraft({ ...draft, apiKey: e.target.value });
                      setTestResult(null);
                    }}
                    placeholder={preset.keyPlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] text-xs font-mono-meta focus:outline-none focus:border-[var(--ink-primary)]"
                  />
                </label>
              )}

              {/* Verification Result */}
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

              <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[var(--sage-ink)]" />
                <span>
                  Saved locally in Folio only. Your drafts are never stored on external servers.
                </span>
              </div>

              {/* Navigation Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    Skip for now
                  </button>
                  <button
                    type="button"
                    disabled={testing || (preset.requiresKey && !draft.apiKey.trim())}
                    onClick={() => {
                      if (draft.provider === 'webchat') {
                        setStep(3);
                      } else {
                        void handleVerifyAndContinue();
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 disabled:opacity-45 cursor-pointer"
                  >
                    <span>
                      {draft.provider === 'webchat'
                        ? 'Continue with Free Web Chat'
                        : testing
                          ? 'Verifying key…'
                          : 'Verify & Continue'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* STEP 3: READY TO WRITE */}
          {step === 3 ? (
            <div className="space-y-7">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--sage-ink)] font-medium mb-2">
                  Step 3 of 3 · Ready
                </p>
                <h1 className="font-serif-book text-3xl font-normal tracking-tight">
                  Your studio is ready.
                </h1>
                <p className="text-xs text-[var(--ink-secondary)] mt-1.5 leading-relaxed">
                  {draft.apiKey.trim() || draft.provider === 'ollama'
                    ? `${preset.label} is configured for Story Bible, Continuity, and Plot audits. You can adjust this anytime under AI Setup.`
                    : 'You’re starting in offline mode. All writing, local Mechanics & Polish, and .docx tools are ready—add an AI key anytime from AI Setup.'}
                </p>
              </div>

              {/* Atmosphere Toggle Card */}
              <div className="p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[var(--ink-primary)]">
                    Choose your reading atmosphere
                  </p>
                  <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                    {isDark ? 'Late-Night Study (dark espresso)' : 'Warm Parchment (daylight paper)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[var(--border-strong)] hover:bg-[var(--hover)] cursor-pointer"
                >
                  {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>Switch to {isDark ? 'Light' : 'Dark'}</span>
                </button>
              </div>

              {/* Start Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] hover:bg-[var(--hover)] text-left transition-colors cursor-pointer"
                >
                  <FileUp className="w-4 h-4 text-[var(--ink-primary)] mb-2" />
                  <p className="text-sm font-medium">Import a manuscript</p>
                  <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                    Drop in a .docx, .pdf, .md, .txt, .rtf, or .html draft and split chapters automatically.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onComplete(draft, !draft.apiKey.trim() && draft.provider !== 'ollama')}
                  className="p-4 rounded-lg bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 text-left transition-opacity cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 mb-2" />
                  <p className="text-sm font-medium">Open my Bookshelf →</p>
                  <p className="text-xs opacity-80 mt-0.5">
                    Explore the sample novel or start a blank manuscript right away.
                  </p>
                </button>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to AI connection</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
