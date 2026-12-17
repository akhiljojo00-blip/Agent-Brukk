import type { ReactNode } from 'react';

function renderInline(text: string): ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
      return (
        <code
          key={i}
          className="rounded border border-[#242C37] bg-[#0B0E12] px-1.5 py-0.5 font-mono text-[12px] text-[var(--accent)]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
      return (
        <strong key={i} className="font-semibold text-[#F0F6FC]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noreferrer"
          className="underline decoration-[var(--accent)]/60 underline-offset-2 hover:text-[var(--accent)]"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return tok;
  });
}

function renderBlock(block: string, blockIdx: number): ReactNode {
  const lines = block.split('\n');

  // Markdown table
  if (
    lines.length >= 2 &&
    lines[0].trim().startsWith('|') &&
    lines[1].trim().match(/^\|[\s:-]+\|/)
  ) {
    const parseRow = (row: string) =>
      row
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
    const headers = parseRow(lines[0]);
    const rows = lines.slice(2).map(parseRow);
    return (
      <div key={blockIdx} className="my-2 overflow-x-auto rounded border border-[#242C37]">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[#0B0E12] text-[#C9D1D9]">
            <tr>
              {headers.map((h, i) => (
                <th key={i} className="border-b border-[#242C37] px-3 py-1.5 font-semibold">
                  {renderInline(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri} className="border-b border-[#242C37]/60 last:border-b-0">
                {r.map((cell, ci) => (
                  <td key={ci} className="px-3 py-1.5 text-[#C9D1D9]">
                    {renderInline(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div key={blockIdx} className="space-y-1.5">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="pt-1 font-display text-sm font-semibold text-[#F0F6FC]">
              {renderInline(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={i} className="pt-1 font-display text-base font-semibold text-[#F0F6FC]">
              {renderInline(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={i} className="pt-1 font-display text-lg font-bold text-[#F0F6FC]">
              {renderInline(trimmed.slice(2))}
            </h2>
          );
        }
        if (/^[-*]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
              <span>{renderInline(trimmed.replace(/^[-*]\s+/, ''))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(trimmed)) {
          const m = trimmed.match(/^(\d+\.)\s+(.*)$/);
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="font-mono text-xs text-[var(--accent)]">{m?.[1]}</span>
              <span>{renderInline(m?.[2] ?? trimmed)}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

export function MarkdownMessage({ content }: { content: string }) {
  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-[#E6EDF3]">
      {segments.map((seg, idx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3);
          const firstNl = inner.indexOf('\n');
          const lang = firstNl !== -1 ? inner.slice(0, firstNl).trim() : '';
          const code = firstNl !== -1 ? inner.slice(firstNl + 1) : inner;
          return (
            <div
              key={idx}
              className="overflow-hidden rounded-md border border-[#242C37] bg-[#0B0E12]"
            >
              {lang && (
                <div className="border-b border-[#242C37] px-3 py-1 font-mono text-[10px] text-[#8B949E]">
                  {lang}
                </div>
              )}
              <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-[#E6EDF3]">
                <code>{code}</code>
              </pre>
            </div>
          );
        }
        if (!seg.trim()) return null;
        return seg
          .split(/\n{2,}/)
          .map((block, bIdx) => renderBlock(block, idx * 100 + bIdx));
      })}
    </div>
  );
}
