import { textBlocks } from '@/lib/question-text';
import styles from './question-text.module.css';

/** A question's text, its tables shown as tables. `tablesOnly`: where the text itself is already on the screen. */
export function QuestionText({
  text,
  as: Tag = 'p',
  className,
  tablesOnly = false,
}: {
  text: string;
  as?: 'h1' | 'h2' | 'p' | 'span';
  className?: string;
  tablesOnly?: boolean;
}) {
  return textBlocks(text).map((b, i) => {
    if ('text' in b)
      return tablesOnly ? null : (
        <Tag key={i} className={className}>
          {b.text}
        </Tag>
      );
    return (
      <div key={i} className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              {b.head.map((c, j) => (
                <th key={j} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, k) => (
              <tr key={k}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  });
}
