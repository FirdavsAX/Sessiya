// A table inside a question's text (docs/07 §2.2): lines like "| a | b |", the
// first of them the heading.

export type TextBlock = { text: string } | { head: string[]; rows: string[][] };

const ROW = /^\s*\|(.*)\|\s*$/;
/** Markdown's line under the heading says nothing here */
const RULE = /^[\s|:-]+$/;

const cells = (line: string): string[] => ROW.exec(line)![1]!.split('|').map((c) => c.trim());

/** The text cut into plain parts and tables, in order. A single row is not a table. */
export function textBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  const lines = text.split(/\r?\n/);
  let plain: string[] = [];
  const flush = () => {
    const part = plain.join('\n').trim();
    if (part) blocks.push({ text: part });
    plain = [];
  };
  for (let i = 0; i < lines.length; ) {
    let end = i;
    while (end < lines.length && ROW.test(lines[end]!)) end++;
    const rows = lines.slice(i, end).filter((l) => !RULE.test(l)).map(cells);
    if (rows.length < 2) {
      end = Math.max(end, i + 1);
      plain.push(...lines.slice(i, end));
    } else {
      flush();
      const width = Math.max(...rows.map((r) => r.length));
      const [head, ...body] = rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')]);
      blocks.push({ head: head!, rows: body });
    }
    i = end;
  }
  flush();
  return blocks;
}

/** The text without its tables, for lists; a preview may have cut the last row short. */
export function questionLine(text: string): string {
  const kept = text.split(/\r?\n/).filter((l) => !l.trimStart().startsWith('|')).join(' ').trim();
  return kept || text;
}
