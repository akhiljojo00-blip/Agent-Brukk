import type OpenAI from 'openai';
import { z } from 'zod';
import { getWorkspaceRoot } from '../guardrails/workspace.js';
import { smartRouter } from '../router.js';
import {
  ListDirSchema,
  ReadFileSchema,
  SearchCodeSchema,
  executeListDir,
  executeReadFile,
  executeSearchCode,
} from '../tools/readTools.js';

export const ExploreCodebaseSchema = z.object({
  query: z.string().trim().min(1, 'query is required').max(1000),
  path: z.string().trim().max(500).optional(),
});

const SUBAGENT_MAX_STEPS = 6;
const MAX_SUMMARY_CHARS = 4_000;

const READ_ONLY_SUBAGENT_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'List files and subdirectories in the target workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative directory path (default ".").' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file from the workspace with line numbers.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path.' },
          startLine: { type: 'integer', description: 'Optional 1-based start line.' },
          endLine: { type: 'integer', description: 'Optional 1-based end line.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description: 'Search for text or regex across workspace files.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search text or regex.' },
          path: { type: 'string', description: 'Optional relative subdirectory.' },
          isRegex: { type: 'boolean', description: 'Treat query as regex.' },
        },
        required: ['query'],
      },
    },
  },
];

function executeSubagentReadTool(name: string, rawArgs: unknown): string {
  try {
    switch (name) {
      case 'list_dir':
        return executeListDir(ListDirSchema.parse(rawArgs ?? {}));
      case 'read_file':
        return executeReadFile(ReadFileSchema.parse(rawArgs));
      case 'search_code':
        return executeSearchCode(SearchCodeSchema.parse(rawArgs));
      default:
        return `Tool "${name}" is not available in explore_codebase (read-only).`;
    }
  } catch (err: unknown) {
    return `Tool error (${name}): ${err instanceof Error ? err.message : 'Failed'}`;
  }
}

export async function runExploreSubagent(
  args: z.infer<typeof ExploreCodebaseSchema>,
  signal?: AbortSignal,
): Promise<{ summary: string; stepsUsed: number; ok: boolean }> {
  const root = getWorkspaceRoot();
  const scopeHint = args.path ? `Focus on path: ${args.path}` : 'Start from workspace root "."';

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {
      role: 'system',
      content: [
        `You are a read-only codebase explorer sub-agent for workspace: ${root}`,
        'You ONLY have list_dir, read_file, and search_code.',
        'Investigate the query quickly (max 6 steps) and return a concise structured summary with: relevant file paths, key symbol names with line numbers, and a direct answer.',
        'Never invent file paths or symbol names you did not observe.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `${scopeHint}\n\nQuery: ${args.query}`,
    },
  ];

  let stickyModelKey: string | undefined;
  let stepsUsed = 0;

  for (let step = 1; step <= SUBAGENT_MAX_STEPS; step++) {
    stepsUsed = step;
    if (signal?.aborted) {
      return { summary: 'Codebase exploration aborted.', stepsUsed: step - 1, ok: false };
    }

    const completion = await smartRouter.routeCompletion({
      role: 'fast',
      requireTools: true,
      messages,
      tools: READ_ONLY_SUBAGENT_TOOLS,
      temperature: 0.1,
      maxTokens: 2048,
      preferredModelKey: stickyModelKey,
      signal,
    });

    stickyModelKey = `${completion.providerId}:${completion.modelId}`;

    if (completion.toolCalls.length === 0) {
      const text = (completion.content || '(no findings)').trim();
      const capped =
        text.length > MAX_SUMMARY_CHARS
          ? `${text.slice(0, MAX_SUMMARY_CHARS)}\n... [truncated]`
          : text;
      return { summary: capped, stepsUsed, ok: true };
    }

    messages.push({
      role: 'assistant',
      content: completion.content || null,
      tool_calls: completion.toolCalls,
    });

    for (const tc of completion.toolCalls) {
      let parsedArgs: unknown = {};
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }
      const output = executeSubagentReadTool(tc.function.name, parsedArgs);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: output.length > 6000 ? `${output.slice(0, 6000)}\n... [truncated]` : output,
      });
    }
  }

  return {
    summary: 'Reached sub-agent 6-step exploration limit without final summary.',
    stepsUsed,
    ok: true,
  };
}
