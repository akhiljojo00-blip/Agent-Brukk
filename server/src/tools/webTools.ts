import dns from 'node:dns/promises';
import net from 'node:net';
import { z } from 'zod';

export const FetchUrlSchema = z.object({
  url: z.string().trim().url('Valid http(s) URL is required').max(2048),
});

const MAX_OUTPUT_CHARS = 12_000;
const FETCH_TIMEOUT_MS = 15_000;

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (net.isIPv4(lower)) {
    return isPrivateOrLoopbackIPv4(lower);
  }
  if (net.isIPv6(lower)) {
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe80:')) return true; // link-local
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrLoopbackIPv4(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.`);
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0'
  ) {
    throw new Error(`Blocked SSRF target host: "${host}".`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrLoopbackIp(host)) {
      throw new Error(`Blocked private/loopback IP target: "${host}".`);
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (resolved.length === 0) {
    throw new Error(`Could not resolve hostname "${host}".`);
  }
  for (const record of resolved) {
    if (isPrivateOrLoopbackIp(record.address)) {
      throw new Error(`Blocked SSRF target "${host}" (resolved to private IP ${record.address}).`);
    }
  }

  return parsed;
}

function htmlToReadableText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export async function executeFetchUrl(
  args: z.infer<typeof FetchUrlSchema>,
  signal?: AbortSignal,
): Promise<string> {
  let currentUrl = await assertSafePublicUrl(args.url);
  const timeoutSignal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  let response: Response | null = null;
  for (let redirects = 0; redirects < 4; redirects++) {
    response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: combinedSignal,
      headers: {
        'User-Agent': 'Agent-Brukk/1.0 (+https://localhost)',
        Accept: 'text/html,application/json,text/plain,text/markdown;q=0.9,*/*;q=0.5',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafePublicUrl(nextUrl);
      continue;
    }
    break;
  }

  if (!response) {
    throw new Error('No response received.');
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} from ${currentUrl.toString()}`);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const rawBody = await response.text();
  const cleaned =
    contentType.includes('text/html') || rawBody.trimStart().startsWith('<!')
      ? htmlToReadableText(rawBody)
      : rawBody.trim();

  const truncated = cleaned.length > MAX_OUTPUT_CHARS;
  const outputText = truncated
    ? `${cleaned.slice(0, MAX_OUTPUT_CHARS)}\n\n... [truncated at ${MAX_OUTPUT_CHARS} chars]`
    : cleaned;

  return `URL: ${currentUrl.toString()}\nStatus: ${response.status}\n\n${outputText}`;
}
