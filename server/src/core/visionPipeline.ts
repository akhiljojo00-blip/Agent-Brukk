import type OpenAI from 'openai';
import type { ProviderId } from '../providers.js';
import { type FailoverAttempt, smartRouter } from '../router.js';

export interface VisionAttachment {
  dataUrl: string;
  name?: string;
}

export interface ExtractVisualSpecInput {
  prompt: string;
  images: VisionAttachment[];
  signal?: AbortSignal;
}

export interface ExtractVisualSpecResult {
  spec: string;
  providerId: ProviderId;
  modelId: string;
  displayName: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
  latencyMs: number;
  trace: FailoverAttempt[];
}

const VISION_EXTRACTION_SYSTEM_PROMPT = [
  'You are a precision UI/Visual Spec extractor for a coding agent.',
  'Analyze the attached image(s) in relation to the user request and output ONLY a concise, structured Visual Spec (max ~350 words) covering:',
  '1. Layout & Structure (regions, grid/flex arrangement, hierarchy)',
  '2. Colors & Theme (background, surface, text, accent hex/tones)',
  '3. Typography & Exact Visible Text (headings, labels, buttons, error messages, numbers)',
  '4. Components & Spacing (inputs, cards, badges, icons, padding/alignment)',
  '5. Visual Issues / Gaps (if any overlap, clipping, contrast, or broken state is visible)',
  'Do NOT write code or implementation steps; output only the factual Visual Spec.',
].join('\n');

export async function extractVisualSpec(
  input: ExtractVisualSpecInput,
): Promise<ExtractVisualSpecResult> {
  const startedAt = Date.now();

  const contentParts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    {
      type: 'text',
      text: `User request: ${input.prompt}\n\nExtract the structured Visual Spec from the attached image(s).`,
    },
    ...input.images.map((img) => ({
      type: 'image_url' as const,
      image_url: { url: img.dataUrl },
    })),
  ];

  const completion = await smartRouter.routeCompletion({
    role: 'vision',
    requireTools: false,
    requireVision: true,
    temperature: 0.1,
    maxTokens: 900,
    signal: input.signal,
    messages: [
      { role: 'system', content: VISION_EXTRACTION_SYSTEM_PROMPT },
      { role: 'user', content: contentParts },
    ],
  });

  return {
    spec: completion.content.trim() || '(No visual details extracted)',
    providerId: completion.providerId,
    modelId: completion.modelId,
    displayName: completion.displayName,
    usage: completion.usage,
    latencyMs: Date.now() - startedAt,
    trace: completion.trace,
  };
}
