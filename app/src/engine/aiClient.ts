import { GoogleGenAI } from '@google/genai';
import type { AIConfig, AIProvider } from '../types';

export interface AIActivitySnapshot {
  activeCount: number;
  canCancel: boolean;
}

let activeAICalls = 0;
let activeCancelHandler: (() => void) | null = null;
let aiActivitySnapshot: AIActivitySnapshot = { activeCount: 0, canCancel: false };
const aiActivityListeners = new Set<() => void>();

function emitAIActivity(): void {
  aiActivitySnapshot = {
    activeCount: activeAICalls,
    canCancel: activeCancelHandler !== null
  };
  aiActivityListeners.forEach((listener) => listener());
}

function beginAIActivity(): void {
  activeAICalls += 1;
  emitAIActivity();
}

function endAIActivity(): void {
  activeAICalls = Math.max(0, activeAICalls - 1);
  emitAIActivity();
}

export function subscribeAIActivity(listener: () => void): () => void {
  aiActivityListeners.add(listener);
  return () => {
    aiActivityListeners.delete(listener);
  };
}

export function getAIActivitySnapshot(): AIActivitySnapshot {
  return aiActivitySnapshot;
}

export function registerAICancelHandler(handler: (() => void) | null): void {
  activeCancelHandler = handler;
  emitAIActivity();
}

export function cancelActiveAI(): void {
  activeCancelHandler?.();
}

export interface AIProgressEvent {
  stage: 'connecting' | 'thinking' | 'streaming' | 'fallback';
  model: string;
  charsReceived?: number;
  note?: string;
}

export interface RunAIOptions {
  /** Optional JSON Schema enforced natively by Gemini Interactions API `response_format`. */
  jsonSchema?: Record<string, unknown>;
  /** Thinking depth for Gemini 4 / 3.5 models (defaults to 'medium' for reasoning, 'low' for fast). */
  thinkingLevel?: 'low' | 'medium' | 'high';
  /** Real-time progress updates (thinking, streaming bytes, model fallback). */
  onProgress?: (event: AIProgressEvent) => void;
  /** Allows cancelling an in-flight request cleanly. */
  signal?: AbortSignal;
}

export const PROVIDER_PRESETS: Record<
  AIProvider,
  {
    label: string;
    fastModel: string;
    reasoningModel: string;
    keyPlaceholder: string;
    helpUrl: string;
    helpLabel: string;
    requiresKey: boolean;
  }
> = {
  gemini: {
    label: 'Google Gemini (Free Key)',
    fastModel: 'gemini-3.5-flash-lite',
    reasoningModel: 'gemini-helium',
    keyPlaceholder: 'AIza…',
    helpUrl: 'https://aistudio.google.com/apikey',
    helpLabel: 'Get a free Gemini key (no card)',
    requiresKey: true
  },
  webchat: {
    label: 'Free Web Chat (Copy & Paste)',
    fastModel: 'ChatGPT / Claude / Gemini Web',
    reasoningModel: 'ChatGPT / Claude / Gemini Web',
    keyPlaceholder: 'No API key required',
    helpUrl: 'https://gemini.google.com',
    helpLabel: 'Works with any free AI chat account',
    requiresKey: false
  },
  openai: {
    label: 'OpenAI (ChatGPT)',
    fastModel: 'gpt-4o-mini',
    reasoningModel: 'gpt-4o',
    keyPlaceholder: 'sk-…',
    helpUrl: 'https://platform.openai.com/api-keys',
    helpLabel: 'Get an OpenAI API key',
    requiresKey: true
  },
  anthropic: {
    label: 'Anthropic Claude',
    fastModel: 'claude-3-5-haiku-latest',
    reasoningModel: 'claude-sonnet-4-20250514',
    keyPlaceholder: 'sk-ant-…',
    helpUrl: 'https://console.anthropic.com/settings/keys',
    helpLabel: 'Get a Claude API key',
    requiresKey: true
  },
  ollama: {
    label: 'Local AI (Ollama / LM Studio)',
    fastModel: 'llama3.1',
    reasoningModel: 'llama3.1',
    keyPlaceholder: 'Optional (leave blank for local Ollama)',
    helpUrl: 'https://ollama.com',
    helpLabel: 'Download Ollama for free offline AI',
    requiresKey: false
  }
};

export function isAIConfigured(config: AIConfig): boolean {
  if (config.provider === 'webchat') return true;
  if (config.provider === 'ollama') return Boolean(config.baseUrl?.trim());
  return Boolean(config.apiKey.trim());
}

function formatFriendlyError(providerLabel: string, err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'AbortError' || msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('cancelled')) {
    return new Error('Scan cancelled.');
  }
  if (msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('rate')) {
    return new Error(
      `${providerLabel} free-tier rate limit reached (429). Wait ~30 seconds and try again.`
    );
  }
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.toLowerCase().includes('api key not valid') ||
    msg.toLowerCase().includes('api_key_invalid')
  ) {
    return new Error(`${providerLabel} rejected the API key. Double-check your key in AI Setup.`);
  }
  return new Error(msg.slice(0, 240));
}

// Quota-aware free-tier pools (matching Google AI Studio free-tier limits):
// - gemini-helium & gemini-4-hydrogen: 5 RPM / 20 RPD flagship reasoning (ideal for on-demand Editorial Letters)
// - gemini-3.5-flash-lite & gemini-3.1-flash-lite: 15 RPM / 500 RPD each (1,000 RPD free workhorses)
// - gemini-3.8-flash, 3.6-flash, 3-flash: 5 RPM / 20 RPD secondary fallbacks
const GEMINI_FREE_FALLBACK_REASONING = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash'
];

const GEMINI_FREE_FALLBACK_FAST = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3-flash'
];

// In-memory cooldown tracker so we never hammer a model that just returned 429 or 503
const modelCooldownUntil = new Map<string, number>();

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldown(model: string, msg: string): void {
  const lower = msg.toLowerCase();
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit')) {
    // Daily or per-minute quota hit -> cool down for 3 minutes
    modelCooldownUntil.set(model, Date.now() + 180_000);
  } else if (lower.includes('503') || lower.includes('high demand') || lower.includes('unavailable')) {
    // Temporary high-demand spike -> cool down for 45 seconds
    modelCooldownUntil.set(model, Date.now() + 45_000);
  }
}

async function streamGeminiInteraction(
  ai: GoogleGenAI,
  model: string,
  thinkingLevel: 'low' | 'medium' | 'high',
  systemInstruction: string,
  userPrompt: string,
  options?: RunAIOptions
): Promise<string> {
  if (options?.signal?.aborted) {
    throw new Error('Scan cancelled.');
  }

  options?.onProgress?.({ stage: 'connecting', model });

  const responseFormat = options?.jsonSchema
    ? {
        type: 'text' as const,
        mime_type: 'application/json' as const,
        schema: options.jsonSchema
      }
    : {
        type: 'text' as const,
        mime_type: 'application/json' as const
      };

  // Race against a timeout & optional user AbortSignal
  const timeoutMs = thinkingLevel === 'high' ? 90_000 : thinkingLevel === 'medium' ? 75_000 : 45_000;
  let timer: number | undefined;

  const streamPromise = ai.interactions.create(
    {
      model,
      system_instruction: systemInstruction,
      input: userPrompt,
      store: false,
      stream: true,
      generation_config: {
        thinking_level: thinkingLevel,
        max_output_tokens: 32_768
      },
      response_format: responseFormat
    },
    {
      retries: { strategy: 'none' },
      maxRetries: 0,
      ...(options?.signal ? { signal: options.signal } : {})
    }
  );

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      reject(new Error(`Gemini (${model}) timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
  });

  try {
    const stream = await Promise.race([streamPromise, timeoutPromise]);
    let collected = '';
    let currentStepType: string | undefined;
    let lastProgressAt = 0;

    for await (const event of stream) {
      if (options?.signal?.aborted) {
        throw new Error('Scan cancelled.');
      }
      if (event.event_type === 'step.start') {
        const stepType = (event as { step?: { type?: string } }).step?.type;
        currentStepType = stepType;
        if (stepType === 'thought') {
          options?.onProgress?.({ stage: 'thinking', model });
        } else if (stepType === 'model_output') {
          options?.onProgress?.({ stage: 'streaming', model, charsReceived: collected.length });
        }
      } else if (event.event_type === 'step.delta') {
        const delta = (event as { delta?: { type?: string; text?: string } }).delta;
        if (
          delta?.type === 'text' &&
          typeof delta.text === 'string' &&
          currentStepType !== 'thought'
        ) {
          collected += delta.text;
          const now = Date.now();
          if (now - lastProgressAt > 180) {
            lastProgressAt = now;
            options?.onProgress?.({ stage: 'streaming', model, charsReceived: collected.length });
          }
        } else if (delta?.type === 'thought_summary') {
          options?.onProgress?.({ stage: 'thinking', model });
        }
      } else if (event.event_type === 'interaction.completed') {
        const interaction = (
          event as {
            interaction?: {
              output_text?: string;
              steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
            };
          }
        ).interaction;
        if (interaction?.output_text && interaction.output_text.trim().length > 0) {
          collected = interaction.output_text;
        } else if (!collected.trim() && Array.isArray(interaction?.steps)) {
          const fallbackText = interaction.steps
            .filter((s) => s.type === 'model_output')
            .flatMap((s) => s.content ?? [])
            .filter((c) => c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text!)
            .join('');
          if (fallbackText.trim()) collected = fallbackText;
        }
      }
    }

    if (!collected.trim()) {
      throw new Error(`Gemini (${model}) returned an empty response.`);
    }
    return collected;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

async function callGeminiWithFallback(
  apiKey: string,
  preferredModel: string,
  tier: 'fast' | 'reasoning',
  systemInstruction: string,
  userPrompt: string,
  options?: RunAIOptions
): Promise<string> {
  // Disable the SDK's default 5x retries so a 503/429 never burns 5/5 RPM on one model;
  // our cooldown tracker + fallback pool switches cleanly to a healthy model on attempt 1.
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { retryOptions: { attempts: 1 } }
  });
  const fallbackPool =
    tier === 'fast' ? GEMINI_FREE_FALLBACK_FAST : GEMINI_FREE_FALLBACK_REASONING;
  const allCandidates = Array.from(new Set([preferredModel, ...fallbackPool].filter(Boolean)));
  // Prioritize models NOT currently on 429/503 cooldown so parallel passes don't hammer overloaded models
  const freshCandidates = allCandidates.filter((m) => !isModelCoolingDown(m));
  const candidateModels = freshCandidates.length > 0 ? freshCandidates : allCandidates;
  const thinkingLevel = options?.thinkingLevel ?? (tier === 'fast' ? 'low' : 'medium');

  let lastErr: unknown = null;

  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i];
    try {
      return await streamGeminiInteraction(
        ai,
        model,
        thinkingLevel,
        systemInstruction,
        userPrompt,
        options
      );
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (options?.signal?.aborted || msg === 'Scan cancelled.') {
        throw new Error('Scan cancelled.');
      }
      // Bad API key: stop immediately
      if (
        msg.includes('401') ||
        msg.includes('403') ||
        msg.toLowerCase().includes('api key not valid') ||
        msg.toLowerCase().includes('api_key_invalid')
      ) {
        throw formatFriendlyError('Google Gemini', err);
      }

      markModelCooldown(model, msg);

      const nextModel = candidateModels[i + 1];
      if (nextModel) {
        console.warn(`[Alle AI] ${model} failed (${msg}), falling back to ${nextModel}`);
        options?.onProgress?.({
          stage: 'fallback',
          model: nextModel,
          note: `${model} busy/quota-limited — switching to ${nextModel}…`
        });
      }
    }
  }

  throw formatFriendlyError('Google Gemini', lastErr ?? new Error('Gemini returned an empty response.'));
}

/**
 * Unified text completion across Gemini (v1 Interactions API + streaming + JSON Schema),
 * OpenAI, Anthropic Claude, and Local OpenAI-compatible (Ollama).
 */
export async function runAIText(
  config: AIConfig,
  tier: 'fast' | 'reasoning',
  systemInstruction: string,
  userPrompt: string,
  options?: RunAIOptions
): Promise<string> {
  beginAIActivity();
  try {
    return await runAITextInternal(config, tier, systemInstruction, userPrompt, options);
  } finally {
    endAIActivity();
  }
}

async function runAITextInternal(
  config: AIConfig,
  tier: 'fast' | 'reasoning',
  systemInstruction: string,
  userPrompt: string,
  options?: RunAIOptions
): Promise<string> {
  const model = tier === 'fast' ? config.fastModel : config.reasoningModel;

  if (config.provider === 'gemini') {
    return callGeminiWithFallback(
      config.apiKey.trim(),
      model,
      tier,
      systemInstruction,
      userPrompt,
      options
    );
  }

  if (config.provider === 'openai' || config.provider === 'ollama') {
    const endpoint =
      config.provider === 'ollama'
        ? `${(config.baseUrl || 'http://localhost:11434/v1').replace(/\/$/, '')}/chat/completions`
        : 'https://api.openai.com/v1/chat/completions';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = window.setTimeout(() => controller.abort(), 75_000);
    try {
      options?.onProgress?.({ stage: 'connecting', model });
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt }
          ]
        })
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(
          `${PROVIDER_PRESETS[config.provider].label} error (${res.status}): ${errText.slice(0, 140)}`
        );
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content ?? '';
    } finally {
      window.clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  // Anthropic Claude
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 75_000);
  try {
    options?.onProgress?.({ stage: 'connecting', model });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        system: systemInstruction,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Claude error (${res.status}): ${errText.slice(0, 140)}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    return (data.content ?? [])
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text)
      .join('\n');
  } finally {
    window.clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Calibrated second-pass continuity verifier powered by `gemini-decision-2` (v1beta).
 * Evaluates each candidate conflict with 0 output tokens (10,000 RPD free) to filter out
 * intentional plot twists, surreal/supernatural shifts, and narrator-acknowledged changes.
 * Fails open safely if the user is not on Gemini or if the Decisions API is unavailable.
 */
export interface ContinuityCandidateForVerification {
  id: string;
  bookType: 'fiction' | 'nonfiction';
  genre: string;
  worldNotes?: string;
  earlierChapterNumber: number;
  earlierExcerpt: string;
  earlierPhrase: string;
  chapterNumber: number;
  currentExcerpt: string;
  currentPhrase: string;
  summary: string;
}

export async function verifyContinuityWithDecision2(
  config: AIConfig,
  candidates: ContinuityCandidateForVerification[],
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<Map<string, 'must-check' | 'note'>> {
  const verdict = new Map<string, 'must-check' | 'note'>(
    candidates.map((c) => [c.id, 'must-check'])
  );
  if (config.provider !== 'gemini' || !config.apiKey.trim() || candidates.length === 0) {
    return verdict;
  }

  beginAIActivity();
  try {
    options?.onProgress?.({
      stage: 'thinking',
      model: 'gemini-decision-2',
      note: `Verifying ${candidates.length} candidate${candidates.length === 1 ? '' : 's'} (gemini-decision-2)`
    });

    // Batch ALL candidates into ONE single `gemini-decision-2` call (per Decisions API docs:
    // supports 1 to 1,000 independent questions in one pass, 0 output tokens, 10,000 RPD free!)
    const ai = new GoogleGenAI({
      apiKey: config.apiKey.trim(),
      apiVersion: 'v1beta',
      httpOptions: { retryOptions: { attempts: 1 } }
    });

    const first = candidates[0];
    const contextNote = first.worldNotes?.trim()
      ? `\nAuthor's Context & World Rules: ${first.worldNotes.trim()}`
      : '';

    const sharedInput = [
      `Manuscript Type: ${first.bookType} (${first.genre})${contextNote}`,
      '',
      ...candidates.map(
        (c, idx) =>
          `[CANDIDATE ${idx + 1}]\nEarlier (Ch. ${c.earlierChapterNumber}): "${c.earlierExcerpt}" | Phrase: "${c.earlierPhrase}"\nLater (Ch. ${c.chapterNumber}): "${c.currentExcerpt}" | Phrase: "${c.currentPhrase}"\nEditor Note: ${c.summary}`
      )
    ].join('\n\n');

    const questions: Record<string, { type: 'noul'; instructions: string }> = {};
    candidates.forEach((_, idx) => {
      const n = idx + 1;
      questions[`c${idx}_mismatch`] = {
        type: 'noul',
        instructions: `For [CANDIDATE ${n}] only: Answer YES if the two flagged phrases genuinely conflict in a concrete detail (material, color, date, year, age, time, number, location, inventory, or fact). Answer NO if they do not actually contradict each other or are unrelated.`
      };
      questions[`c${idx}_plotbeat`] = {
        type: 'noul',
        instructions: `For [CANDIDATE ${n}] only: Answer YES if the later passage EXPLICITLY EXPLAINS the logical cause or mechanism for why the detail changed (not merely a character noticing or expressing confusion about a paradox). Answer NO if the change is unacknowledged or left unexplained.`
      };
    });

    const decision = await ai.decisions.create({
      model: 'gemini-decision-2',
      input: sharedInput,
      questions
    });

    verdict.clear();
    candidates.forEach((c, idx) => {
      const q1 = decision.answers?.[`c${idx}_mismatch`];
      const q2 = decision.answers?.[`c${idx}_plotbeat`];
      const pMismatch = q1?.type === 'noul' ? q1.noul : 1;
      const pExplicitPlotBeat = q2?.type === 'noul' ? q2.noul : 0;

      console.info(
        `[Alle Decision-2] "${c.earlierPhrase}" vs "${c.currentPhrase}" -> pMismatch=${pMismatch.toFixed(2)}, pExplicitPlotBeat=${pExplicitPlotBeat.toFixed(2)}`
      );

      if (pMismatch < 0.25 || pExplicitPlotBeat >= 0.85) {
        return;
      }
      const severity: 'must-check' | 'note' =
        pMismatch >= 0.55 && pExplicitPlotBeat < 0.5 ? 'must-check' : 'note';
      verdict.set(c.id, severity);
    });

    return verdict;
  } catch (err) {
    console.warn('[Alle AI] gemini-decision-2 verification skipped:', err);
    return verdict;
  } finally {
    endAIActivity();
  }
}

/**
 * Lightweight 5-token ping to confirm the user's API key / local endpoint works.
 */
export async function testAIConnection(config: AIConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const reply = await runAIText(
      config,
      'fast',
      'Respond with valid JSON: {"status":"OK"}',
      'Connection check.',
      {
        thinkingLevel: 'low',
        jsonSchema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status']
        }
      }
    );
    if (reply.trim().length > 0) {
      return {
        ok: true,
        message: `Connected to ${PROVIDER_PRESETS[config.provider].label}`
      };
    }
    return { ok: false, message: 'Connected, but received an empty response.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Connection failed. Check your key or endpoint.'
    };
  }
}
