import type OpenAI from 'openai';
import { smartRouter } from '../router.js';

const COMPACT_TOKEN_THRESHOLD = 5500;
const KEEP_RECENT_TOOL_TURNS = 3;
const TOOL_OUTPUT_COMPACT_CHARS = 400;

function isErrorToolOutput(content: string): boolean {
  return (
    content.startsWith('Tool error') ||
    content.startsWith('Security/Mode Gate') ||
    content.includes('FAILED') ||
    content.includes('TIMEOUT') ||
    /Exit code:\s*[1-9]\d*/i.test(content)
  );
}

export function estimateMessageChars(
  msg: OpenAI.Chat.Completions.ChatCompletionMessageParam,
): number {
  let chars = 0;
  if (typeof msg.content === 'string') {
    chars += msg.content.length;
  } else if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part.type === 'text') {
        chars += part.text.length;
      } else if (part.type === 'image_url') {
        // Count image token overhead conservatively (~1000 chars equiv) without counting base64 length twice
        chars += 1000;
      }
    }
  }
  if (msg.role === 'assistant' && 'tool_calls' in msg && msg.tool_calls) {
    for (const tc of msg.tool_calls) {
      chars += tc.function.name.length + (tc.function.arguments?.length ?? 0);
    }
  }
  return chars;
}

export function estimateMessagesTokens(
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
): number {
  let totalChars = 0;
  for (const m of messages) {
    totalChars += estimateMessageChars(m);
  }
  return Math.ceil(totalChars / 4);
}

export function compactToolOutputs(
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
  keepRecentTurns = KEEP_RECENT_TOOL_TURNS,
): {
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  charsSaved: number;
} {
  const toolTurnIndices: number[] = [];
  const toolCallMeta = new Map<string, { name: string; target: string }>();

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'assistant' && 'tool_calls' in m && m.tool_calls && m.tool_calls.length > 0) {
      toolTurnIndices.push(i);
      for (const tc of m.tool_calls) {
        let target = '';
        try {
          const parsed = tc.function.arguments
            ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
            : {};
          if (typeof parsed.path === 'string') target = parsed.path;
          else if (typeof parsed.command === 'string') target = parsed.command.slice(0, 60);
          else if (typeof parsed.query === 'string') target = parsed.query.slice(0, 60);
        } catch {
          // Ignore malformed args
        }
        toolCallMeta.set(tc.id, { name: tc.function.name, target });
      }
    }
  }

  const cutoffIdx =
    toolTurnIndices.length > keepRecentTurns
      ? toolTurnIndices[toolTurnIndices.length - keepRecentTurns]
      : 0;

  let charsSaved = 0;
  const compacted = messages.map((m, idx) => {
    if (
      idx < cutoffIdx &&
      m.role === 'tool' &&
      typeof m.content === 'string' &&
      m.content.length > TOOL_OUTPUT_COMPACT_CHARS &&
      !isErrorToolOutput(m.content)
    ) {
      const meta = toolCallMeta.get(m.tool_call_id);
      const label = meta
        ? `${meta.name}${meta.target ? ` (${meta.target})` : ''}`
        : 'tool';
      const stub = `[compacted earlier ${label} — ok, ${m.content.length} chars omitted]`;
      charsSaved += Math.max(0, m.content.length - stub.length);
      return {
        ...m,
        content: stub,
      };
    }
    return m;
  });

  return { messages: compacted, charsSaved };
}

function serializeForSummary(
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
): string {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.role === 'system') {
      lines.push(`[system] ${typeof m.content === 'string' ? m.content.slice(0, 400) : ''}`);
    } else if (m.role === 'user') {
      const text =
        typeof m.content === 'string'
          ? m.content
          : m.content
              .filter((p) => p.type === 'text')
              .map((p) => (p as { text: string }).text)
              .join('\n');
      lines.push(`[user] ${text.slice(0, 600)}`);
    } else if (m.role === 'assistant') {
      const text = typeof m.content === 'string' ? m.content.slice(0, 500) : '';
      const calls =
        'tool_calls' in m && m.tool_calls
          ? m.tool_calls.map((tc) => `${tc.function.name}(${tc.function.arguments.slice(0, 80)})`).join(', ')
          : '';
      lines.push(`[assistant] ${text}${calls ? ` [calls: ${calls}]` : ''}`);
    } else if (m.role === 'tool') {
      const text = typeof m.content === 'string' ? m.content.slice(0, 260) : '';
      lines.push(`[tool] ${text}`);
    }
  }
  const joined = lines.join('\n');
  return joined.length > 14_000 ? `${joined.slice(0, 14_000)}\n... [truncated for summary]` : joined;
}

function buildDeterministicFallbackMemory(
  middle: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
): string {
  const userNotes: string[] = [];
  const actions: string[] = [];
  for (const m of middle) {
    if (m.role === 'user' && typeof m.content === 'string') {
      userNotes.push(`- User: ${m.content.replace(/\s+/g, ' ').slice(0, 140)}`);
    } else if (m.role === 'assistant' && 'tool_calls' in m && m.tool_calls) {
      for (const tc of m.tool_calls) {
        actions.push(`- ${tc.function.name}(${tc.function.arguments.slice(0, 70)})`);
      }
    }
  }
  return [
    '<working_memory mode="deterministic-fallback">',
    'Earlier conversation turns compacted:',
    ...userNotes.slice(-5),
    ...actions.slice(-10),
    '</working_memory>',
  ].join('\n');
}

export interface SemanticCompactResult {
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  compacted: boolean;
  tokensSavedEstimate: number;
  usedUtilityModel: boolean;
  summaryText?: string;
}

export async function semanticCompactHistory(input: {
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  force?: boolean;
  thresholdTokens?: number;
  signal?: AbortSignal;
}): Promise<SemanticCompactResult> {
  const beforeTokens = estimateMessagesTokens(input.messages);
  const threshold = input.thresholdTokens ?? COMPACT_TOKEN_THRESHOLD;
  if (!input.force && beforeTokens <= threshold) {
    return {
      messages: input.messages,
      compacted: false,
      tokensSavedEstimate: 0,
      usedUtilityModel: false,
    };
  }

  if (input.messages.length <= 4) {
    return {
      messages: input.messages,
      compacted: false,
      tokensSavedEstimate: 0,
      usedUtilityModel: false,
    };
  }

  const systemMsg = input.messages[0];
  let tailStart = Math.max(1, input.messages.length - 6);
  // Never split an assistant tool_calls message from its tool responses
  while (tailStart > 1 && input.messages[tailStart]?.role === 'tool') {
    tailStart--;
  }

  if (tailStart <= 2) {
    return {
      messages: input.messages,
      compacted: false,
      tokensSavedEstimate: 0,
      usedUtilityModel: false,
    };
  }

  const middle = input.messages.slice(1, tailStart);
  const tail = input.messages.slice(tailStart);

  let workingMemory: string;
  let usedUtilityModel = false;

  try {
    const transcript = serializeForSummary(middle);
    const completion = await smartRouter.routeCompletion({
      role: 'utility',
      requireTools: false,
      temperature: 0.1,
      maxTokens: 700,
      signal: input.signal,
      messages: [
        {
          role: 'system',
          content:
            'Summarize these earlier coding agent turns into a dense <working_memory> block covering: 1) Active goals, 2) Files read/edited, 3) Key decisions, 4) Errors fixed or remaining. Be concise and factual.',
        },
        { role: 'user', content: transcript },
      ],
    });
    const raw = completion.content.trim();
    workingMemory = raw.includes('<working_memory')
      ? raw
      : `<working_memory>\n${raw}\n</working_memory>`;
    usedUtilityModel = true;
  } catch {
    workingMemory = buildDeterministicFallbackMemory(middle);
  }

  const nextMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    systemMsg,
    { role: 'user', content: workingMemory },
    ...tail,
  ];
  const afterTokens = estimateMessagesTokens(nextMessages);

  return {
    messages: nextMessages,
    compacted: true,
    tokensSavedEstimate: Math.max(0, beforeTokens - afterTokens),
    usedUtilityModel,
    summaryText: workingMemory,
  };
}
