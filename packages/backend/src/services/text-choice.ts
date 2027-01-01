/**
 * M44 live finding: the agent asked the owner to choose in text ("1. … 2. … write 1 or 2") instead of with
 * ask_choice buttons. A reply that ends with 2 to 5 numbered options under a question gets the same buttons.
 * Pure: reads only the last lines; the reply text stays as it is.
 */
// “which” alone is no question (“the summary, which I read before”); a real one ends with a question mark.
const CUE = /[?؟]|\b(?:choose|pick|reply with|tell me|decide|your call)\b|(?:اختار|اختر|اكتبلي|كلي|قرار|تختار|منو|شنو)/i;
const plain = (s: string) => s.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
const label = (s: string) => {
  const t = plain(s);
  // "Cameron 18 (subscription:codex). I recommend it, …" → "Cameron 18 (subscription:codex)"
  const head = t.split(/(?<=[.!؟?])\s|\s[—–-]\s|:\s/)[0] ?? t;
  return (head.length >= 2 ? head : t).replace(/[.:]$/, '').slice(0, 80);
};

export function textChoice(text: string): { question: string; options: string[] } | null {
  const lines = text.trim().split('\n').slice(-20);
  // The last run of numbered lines ("1. …", "2) …"), allowing wrapped lines and blank lines between items.
  let end = lines.length - 1;
  while (end >= 0 && !/^\s*\d[.)]\s+\S/.test(lines[end])) { if (lines.length - 1 - end > 4) return null; end--; }
  if (end < 0) return null;
  const items: string[] = []; let i = end, expect: number | null = null, firstIdx = end;
  for (; i >= 0; i--) {
    const m = /^\s*(\d)[.)]\s+(.+)$/.exec(lines[i]);
    if (m) { const n = Number(m[1]); if (expect !== null && n !== expect - 1) break; items.unshift(m[2]); expect = n; firstIdx = i; if (n === 1) break; continue; }
    if (!lines[i].trim() || /^\s{2,}\S/.test(lines[i]) || /^\s*[-*]\s/.test(lines[i])) continue;
    break;
  }
  if (expect !== 1 || items.length < 2 || items.length > 5) return null;
  const before = lines.slice(0, firstIdx).map(plain).filter(Boolean);
  const question = (before.at(-1) ?? '').slice(0, 300);
  const after = lines.slice(end + 1).map(plain).join(' ');
  if (!CUE.test(question) && !CUE.test(after)) return null;
  const options = items.map(label);
  if (new Set(options).size !== options.length || options.some((o) => !o)) return null;
  return { question: question || plain(after).slice(0, 300), options };
}
