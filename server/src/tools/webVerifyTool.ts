import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { z } from 'zod';
import { resolveSafePath } from '../guardrails/workspace.js';

export const VerifyWebFileSchema = z.object({
  path: z.string().min(1, 'path is required'),
});

export interface VerifyWebFileResult {
  ok: boolean;
  path: string;
  summary: string;
  output: string;
}

function checkBalancedBraces(text: string): string | null {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      inComment = true;
      i++;
      continue;
    }
    if (!inDouble && ch === "'" && text[i - 1] !== '\\') {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"' && text[i - 1] !== '\\') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth < 0) return 'Unexpected closing "}" in CSS';
      }
    }
  }
  if (depth !== 0) return `Unbalanced CSS braces (${depth} unclosed "{")`;
  return null;
}

export function executeVerifyWebFile(
  args: z.infer<typeof VerifyWebFileSchema>,
): VerifyWebFileResult {
  const { absolutePath, relativePath } = resolveSafePath(args.path);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`File not found: ${relativePath}`);
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${relativePath}`);
  }
  if (stat.size === 0) {
    return {
      ok: false,
      path: relativePath,
      summary: 'Empty file',
      output: `Verification FAILED (${relativePath}): file is empty.`,
    };
  }
  if (stat.size > 1024 * 1024) {
    throw new Error(`File too large to verify (${stat.size} bytes).`);
  }

  const content = fs.readFileSync(absolutePath, 'utf8');
  const ext = path.extname(relativePath).toLowerCase();
  const errors: string[] = [];
  let checksRun = 0;

  if (ext === '.html' || ext === '.htm') {
    checksRun++;
    if (!/<html\b/i.test(content)) {
      errors.push('Missing <html> tag');
    }
    if (!/<body\b/i.test(content)) {
      errors.push('Missing <body> tag');
    }
    const openScripts = (content.match(/<script\b[^>]*>/gi) ?? []).length;
    const closeScripts = (content.match(/<\/script>/gi) ?? []).length;
    if (openScripts !== closeScripts) {
      errors.push(`Unbalanced <script> tags (${openScripts} opening vs ${closeScripts} closing)`);
    }

    // Parse inline <script> blocks (skip external src= scripts) without executing
    const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let match: RegExpExecArray | null;
    let scriptIdx = 0;
    while ((match = scriptRegex.exec(content)) !== null) {
      const attrs = match[1] ?? '';
      const code = match[2] ?? '';
      if (/\bsrc\s*=/i.test(attrs) || !code.trim()) continue;
      scriptIdx++;
      checksRun++;
      try {
        // vm.Script compiles syntax only; never calls runInContext
        new vm.Script(code, { filename: `${relativePath}#script-${scriptIdx}` });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Syntax error';
        errors.push(`Inline <script> #${scriptIdx} syntax error: ${msg}`);
      }
    }
  } else if (ext === '.js' || ext === '.mjs') {
    checksRun++;
    try {
      new vm.Script(content, { filename: relativePath });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Syntax error';
      // ES module import/export is valid in .mjs / type="module" even though vm.Script expects CJS
      if (!/Cannot use import statement outside a module|Unexpected token 'export'/i.test(msg)) {
        errors.push(`JS syntax error: ${msg}`);
      }
    }
  } else if (ext === '.css') {
    checksRun++;
    const cssErr = checkBalancedBraces(content);
    if (cssErr) errors.push(cssErr);
  } else {
    checksRun++;
  }

  if (errors.length > 0) {
    const summary = errors.join('; ');
    return {
      ok: false,
      path: relativePath,
      summary,
      output: `Verification FAILED (${relativePath}):\n- ${errors.join('\n- ')}`,
    };
  }

  const summary = `${checksRun} check(s) passed (${stat.size} bytes)`;
  return {
    ok: true,
    path: relativePath,
    summary,
    output: `Verification PASSED (${relativePath}): ${summary}`,
  };
}
