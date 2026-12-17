import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AgentEvent, runAgentLoop } from '../server/src/core/loop.js';
import { getWorkspaceRoot, setWorkspaceRoot } from '../server/src/guardrails/workspace.js';
import { smartRouter } from '../server/src/router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

interface EvalSpec {
  id: string;
  title: string;
  prompt: string;
  verifyCommand: string;
}

interface EvalResult {
  id: string;
  passed: boolean;
  readBeforeEdit: boolean;
  verifyAfterEdit: boolean;
  steps: number;
  latencyMs: number;
  failovers: number;
  note: string;
}

function loadFixtures(): Array<{ dir: string; spec: EvalSpec }> {
  const dirs = fs
    .readdirSync(FIXTURES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  return dirs.map((d) => {
    const dir = path.join(FIXTURES_DIR, d.name);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, 'eval.json'), 'utf8')) as EvalSpec;
    return { dir, spec };
  });
}

function runVerifyCommand(command: string, cwd: string): { ok: boolean; error?: string } {
  try {
    execSync(command, { cwd, stdio: 'pipe', timeout: 30_000 });
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Verification failed';
    return { ok: false, error: msg.split('\n')[0] };
  }
}

async function evaluateFixture(fixtureDir: string, spec: EvalSpec): Promise<EvalResult> {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), `forge-eval-${spec.id}-`));
  const previousRoot = getWorkspaceRoot();
  const startedAt = Date.now();

  const toolHistory: string[] = [];
  let failovers = 0;
  let steps = 0;
  let loopError: string | null = null;

  let verify: { ok: boolean; error?: string } = { ok: false, error: 'Not verified' };

  try {
    fs.cpSync(fixtureDir, sandbox, { recursive: true });
    setWorkspaceRoot(sandbox);

    try {
      const outcome = await runAgentLoop(
        {
          prompt: spec.prompt,
          mode: 'build',
          maxSteps: 12,
          autoApproveCommands: true,
        },
        (event: AgentEvent) => {
          if (event.type === 'tool_call') {
            toolHistory.push(event.name);
          } else if (event.type === 'router_failover') {
            failovers += event.attempts.length;
          } else if (event.type === 'router_wait') {
            console.log(`   [router_wait] ${event.reason}`);
          }
        },
      );
      steps = outcome.stepsUsed;
    } catch (err: unknown) {
      loopError = err instanceof Error ? err.message : 'Agent loop error';
    }

    verify = runVerifyCommand(spec.verifyCommand, sandbox);
  } finally {
    setWorkspaceRoot(previousRoot);
    try {
      fs.rmSync(sandbox, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }

  const latencyMs = Date.now() - startedAt;

  const firstRead = toolHistory.indexOf('read_file');
  const firstEdit = toolHistory.findIndex((t) => t === 'apply_diff' || t === 'create_file');
  const lastEdit = Math.max(
    toolHistory.lastIndexOf('apply_diff'),
    toolHistory.lastIndexOf('create_file'),
  );
  const lastRunCmd = toolHistory.lastIndexOf('run_command');

  const readBeforeEdit =
    toolHistory.length > 0 &&
    firstRead !== -1 &&
    (firstEdit === -1 || firstRead < firstEdit);
  const verifyAfterEdit =
    toolHistory.length > 0 &&
    (lastEdit === -1
      ? lastRunCmd !== -1
      : lastRunCmd !== -1 && lastRunCmd > lastEdit);

  return {
    id: spec.id,
    passed: verify.ok && !loopError,
    readBeforeEdit,
    verifyAfterEdit,
    steps,
    latencyMs,
    failovers,
    note: loopError ?? verify.error ?? 'OK',
  };
}

function printMarkdownTable(results: EvalResult[]): void {
  console.log('\n### Forge Agent Eval Results\n');
  console.log('| Fixture | Pass | Read-First | Verify-After | Steps | Latency | Failovers |');
  console.log('|---|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(
      `| ${r.id} | ${r.passed ? 'PASS' : 'FAIL'} | ${r.readBeforeEdit ? 'Yes' : 'No'} | ${
        r.verifyAfterEdit ? 'Yes' : 'No'
      } | ${r.steps} | ${r.latencyMs}ms | ${r.failovers} |`,
    );
  }
  const passCount = results.filter((r) => r.passed).length;
  console.log(`\n**Score:** ${passCount}/${results.length} passed\n`);
}

async function main(): Promise<void> {
  // Ensure local server TypeScript binary (tsc) is on PATH for temp sandboxes
  const localBin = path.resolve(__dirname, '..', 'server', 'node_modules', '.bin');
  if (fs.existsSync(localBin)) {
    process.env.PATH = `${localBin}${path.delimiter}${process.env.PATH ?? ''}`;
  }

  const candidates = smartRouter.getCandidates('code', true);
  if (candidates.length === 0) {
    console.error(
      'No tool-capable "code" model configured. Add and validate a provider key in Model Settings first.',
    );
    process.exitCode = 1;
    return;
  }

  const fixtures = loadFixtures();
  const results: EvalResult[] = [];

  for (let i = 0; i < fixtures.length; i++) {
    const { dir, spec } = fixtures[i];
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 5000));
    }
    console.log(`Running eval: ${spec.id} (${spec.title})...`);
    const result = await evaluateFixture(dir, spec);
    results.push(result);
    if (result.passed) {
      console.log(` -> PASS (${result.steps} steps, ${result.latencyMs}ms)`);
    } else {
      console.log(` -> FAIL (${result.steps} steps, ${result.latencyMs}ms) — Error: ${result.note}`);
    }
  }

  printMarkdownTable(results);
}

void main();
