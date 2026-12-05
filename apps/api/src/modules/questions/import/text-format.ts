import {
  checkCount,
  finishQuestion,
  type ImportIssue,
  type ParseResult,
  type ParsedQuestion,
} from "./parsed-question.js";

/**
 * Text format (docs/07 §2.1, D69):
 *   # Topic            optional; applies to the questions after it
 *   ## Question text   may continue on the next lines until the first option
 *   +correct option
 *   -wrong option
 *   > explanation      optional, after the options
 * Blank lines are ignored. A question with a problem is reported with its line
 * number and left out; the rest still import.
 */
export function parseTextFormat(content: string): ParseResult {
  const lines = content.replace(/^﻿/, "").split(/\r?\n/);
  const questions: ParsedQuestion[] = [];
  const errors: ImportIssue[] = [];

  type Draft = {
    at: number;
    topic: string | null;
    text: string;
    explanation: string | null;
    options: { text: string; correct: boolean }[];
    broken: string | null;
    brokenAt: number;
  };
  let topic: string | null = null;
  let draft: Draft | null = null;

  const close = () => {
    if (!draft) return;
    if (draft.broken)
      errors.push({ at: draft.brokenAt, message: draft.broken });
    else {
      const r = finishQuestion(draft);
      if ("error" in r) errors.push({ at: draft.at, message: r.error });
      else questions.push(r.question);
    }
    draft = null;
  };
  const breakDraft = (d: Draft, at: number, message: string) => {
    if (!d.broken) Object.assign(d, { broken: message, brokenAt: at });
  };

  lines.forEach((raw, i) => {
    const at = i + 1;
    const line = raw.trim();
    if (!line) return;

    if (line.startsWith("##")) {
      close();
      draft = {
        at,
        topic,
        text: line.slice(2).trim(),
        explanation: null,
        options: [],
        broken: null,
        brokenAt: 0,
      };
      return;
    }
    if (line.startsWith("#")) {
      close();
      topic = line.slice(1).trim() || null;
      return;
    }
    const d = draft as Draft | null;
    if (!d) {
      errors.push({
        at,
        message: 'Qator savoldan oldin keldi: savol "##" bilan boshlanadi',
      });
      return;
    }
    if (line.startsWith("+") || line.startsWith("-")) {
      if (d.explanation !== null)
        breakDraft(
          d,
          at,
          'Variant izohdan keyin keldi: izoh (">") variantlardan keyin yoziladi',
        );
      d.options.push({ text: line.slice(1), correct: line.startsWith("+") });
      return;
    }
    if (line.startsWith(">")) {
      const part = line.slice(1).trim();
      d.explanation =
        d.explanation === null ? part : `${d.explanation}\n${part}`;
      return;
    }
    if (d.options.length === 0) {
      d.text = `${d.text}\n${line}`;
      return;
    }
    breakDraft(
      d,
      at,
      'Noma\'lum qator: variant "+" yoki "-" bilan, izoh ">" bilan boshlanadi',
    );
  });
  close();

  return checkCount({ questions, errors, warnings: [] });
}
