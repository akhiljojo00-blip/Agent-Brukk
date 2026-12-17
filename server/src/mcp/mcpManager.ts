import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type OpenAI from 'openai';
import { z } from 'zod';
import { getWorkspaceRoot } from '../guardrails/workspace.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT_MCP_CONFIG = path.resolve(__dirname, '..', '..', '..', '.forge', 'mcp.json');

const McpServerConfigSchema = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string()).optional(),
  disabled: z.boolean().default(false),
  readOnly: z.boolean().default(false),
});

const McpConfigFileSchema = z.object({
  mcpServers: z.record(McpServerConfigSchema).default({}),
});

type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

interface DiscoveredMcpTool {
  namespacedName: string;
  originalName: string;
  serverName: string;
  readOnly: boolean;
  schema: OpenAI.Chat.Completions.ChatCompletionTool;
}

interface ManagedMcpServer {
  name: string;
  status: 'connected' | 'error' | 'disabled';
  readOnly: boolean;
  error?: string;
  client?: Client;
  tools: DiscoveredMcpTool[];
}

const CONNECT_TIMEOUT_MS = 10_000;
const MAX_TOOL_OUTPUT_CHARS = 16_000;

function sanitizeIdentifier(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'tool';
}

function sanitizeJsonSchema(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') {
    return { type: 'object', properties: {} };
  }
  const obj = raw as Record<string, unknown>;
  const properties =
    obj.properties && typeof obj.properties === 'object' ? obj.properties : {};
  const required = Array.isArray(obj.required)
    ? obj.required.filter((r): r is string => typeof r === 'string')
    : undefined;

  return {
    type: 'object',
    properties,
    ...(required && required.length > 0 ? { required } : {}),
  };
}

function resolveMcpConfigPath(): string | null {
  try {
    const wsConfig = path.join(getWorkspaceRoot(), '.forge', 'mcp.json');
    if (fs.existsSync(wsConfig) && fs.lstatSync(wsConfig).isFile()) {
      return wsConfig;
    }
  } catch {
    // Ignore workspace read errors
  }

  if (fs.existsSync(APP_ROOT_MCP_CONFIG) && fs.lstatSync(APP_ROOT_MCP_CONFIG).isFile()) {
    return APP_ROOT_MCP_CONFIG;
  }

  return null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

class McpManager {
  private servers = new Map<string, ManagedMcpServer>();
  private toolIndex = new Map<string, DiscoveredMcpTool>();
  private configPath: string | null = null;
  private initialized = false;
  private loadingPromise: Promise<void> | null = null;

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (!this.loadingPromise) {
      this.loadingPromise = this.reload().finally(() => {
        this.loadingPromise = null;
      });
    }
    await this.loadingPromise;
  }

  public async reload(): Promise<void> {
    await this.disconnectAll();
    this.configPath = resolveMcpConfigPath();
    this.initialized = true;

    if (!this.configPath) {
      return;
    }

    let parsedConfig: z.infer<typeof McpConfigFileSchema>;
    try {
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      parsedConfig = McpConfigFileSchema.parse(raw);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid mcp.json';
      this.servers.set('_config', {
        name: '_config',
        status: 'error',
        readOnly: false,
        error: msg,
        tools: [],
      });
      return;
    }

    const entries = Object.entries(parsedConfig.mcpServers);
    await Promise.all(
      entries.map(([name, cfg]) => this.connectServer(name, cfg)),
    );
  }

  private async connectServer(name: string, cfg: McpServerConfig): Promise<void> {
    if (cfg.disabled) {
      this.servers.set(name, {
        name,
        status: 'disabled',
        readOnly: cfg.readOnly,
        tools: [],
      });
      return;
    }

    const client = new Client(
      { name: 'agent-brukk', version: '0.1.0' },
      { capabilities: {} },
    );

    const safeEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) safeEnv[k] = v;
    }
    if (cfg.env) {
      for (const [k, v] of Object.entries(cfg.env)) {
        safeEnv[k] = v;
      }
    }

    const transport = new StdioClientTransport({
      command: cfg.command,
      args: cfg.args,
      env: safeEnv,
      stderr: 'pipe',
    });

    try {
      await withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, `MCP connect (${name})`);
      const listResult = await withTimeout(
        client.listTools(),
        CONNECT_TIMEOUT_MS,
        `MCP listTools (${name})`,
      );

      const safeServer = sanitizeIdentifier(name);
      const discovered: DiscoveredMcpTool[] = [];

      for (const tool of listResult.tools ?? []) {
        const safeTool = sanitizeIdentifier(tool.name);
        const namespacedName = `mcp__${safeServer}__${safeTool}`;
        const entry: DiscoveredMcpTool = {
          namespacedName,
          originalName: tool.name,
          serverName: name,
          readOnly: cfg.readOnly,
          schema: {
            type: 'function',
            function: {
              name: namespacedName,
              description: `[MCP:${name}] ${tool.description ?? tool.name}`,
              parameters: sanitizeJsonSchema(tool.inputSchema),
            },
          },
        };
        discovered.push(entry);
        this.toolIndex.set(namespacedName, entry);
      }

      this.servers.set(name, {
        name,
        status: 'connected',
        readOnly: cfg.readOnly,
        client,
        tools: discovered,
      });
    } catch (err: unknown) {
      try {
        await client.close();
      } catch {
        // Ignore close error
      }
      this.servers.set(name, {
        name,
        status: 'error',
        readOnly: cfg.readOnly,
        error: err instanceof Error ? err.message : 'Failed to connect MCP server',
        tools: [],
      });
    }
  }

  public async disconnectAll(): Promise<void> {
    const closers: Promise<void>[] = [];
    for (const srv of this.servers.values()) {
      if (srv.client) {
        closers.push(srv.client.close().catch(() => undefined));
      }
    }
    await Promise.all(closers);
    this.servers.clear();
    this.toolIndex.clear();
  }

  public getOpenAITools(mode: 'plan' | 'build'): OpenAI.Chat.Completions.ChatCompletionTool[] {
    const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [];
    for (const tool of this.toolIndex.values()) {
      if (mode === 'plan' && !tool.readOnly) continue;
      tools.push(tool.schema);
    }
    return tools;
  }

  public hasTool(name: string): boolean {
    return this.toolIndex.has(name);
  }

  public async executeTool(
    mode: 'plan' | 'build',
    namespacedName: string,
    rawArgs: unknown,
  ): Promise<{ ok: boolean; output: string }> {
    const tool = this.toolIndex.get(namespacedName);
    if (!tool) {
      return { ok: false, output: `Unknown MCP tool "${namespacedName}".` };
    }
    if (mode === 'plan' && !tool.readOnly) {
      return {
        ok: false,
        output: `Security/Mode Gate: MCP tool "${namespacedName}" requires Build Mode (server "${tool.serverName}" is not marked readOnly).`,
      };
    }

    const server = this.servers.get(tool.serverName);
    if (!server?.client || server.status !== 'connected') {
      return {
        ok: false,
        output: `MCP server "${tool.serverName}" is not connected.`,
      };
    }

    try {
      const argsObj =
        rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
          ? (rawArgs as Record<string, unknown>)
          : {};
      const res = await withTimeout(
        server.client.callTool({
          name: tool.originalName,
          arguments: argsObj,
        }),
        30_000,
        `MCP callTool (${namespacedName})`,
      );

      const contentBlocks = Array.isArray(res.content) ? res.content : [];
      const text = contentBlocks
        .map((block) => {
          if (block && typeof block === 'object' && 'text' in block && typeof block.text === 'string') {
            return block.text;
          }
          return JSON.stringify(block);
        })
        .join('\n')
        .trim();

      const capped =
        text.length > MAX_TOOL_OUTPUT_CHARS
          ? `${text.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n... [truncated at ${MAX_TOOL_OUTPUT_CHARS} chars]`
          : text || '(empty MCP tool response)';

      return {
        ok: !res.isError,
        output: capped,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        output: `MCP tool error (${namespacedName}): ${
          err instanceof Error ? err.message : 'Unknown error'
        }`,
      };
    }
  }

  public getStatus() {
    return {
      configPath: this.configPath,
      servers: Array.from(this.servers.values()).map((s) => ({
        name: s.name,
        status: s.status,
        readOnly: s.readOnly,
        error: s.error ?? null,
        tools: s.tools.map((t) => t.namespacedName),
      })),
    };
  }
}

export const mcpManager = new McpManager();
