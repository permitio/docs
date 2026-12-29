import type { ReactNode } from "react";
import { clsx } from "clsx";
import styles from "./diagrams.module.scss";

interface DiagramFrameProps {
  /** Short name for what the diagram shows (small uppercase label). */
  readonly label: string;
  /** One sentence stating the takeaway, rendered as the figcaption. */
  readonly caption?: string;
  readonly children?: ReactNode;
  readonly className?: string | undefined;
}

/**
 * Shared shell for coded architecture diagrams, ported from
 * the www.permit.io website's diagram frame. Diagrams are real markup,
 * not images, so labels stay accurate, readable by screen readers and search,
 * and correct in both themes.
 */
export default function DiagramFrame({
  label,
  caption,
  children,
  className,
}: DiagramFrameProps): ReactNode {
  return (
    <figure className={clsx(styles.frame, className)}>
      <p className={styles.frameLabel}>{label}</p>
      <div className={styles.frameBody}>{children}</div>
      {caption && <figcaption className={styles.caption}>{caption}</figcaption>}
    </figure>
  );
}

interface DecisionReceiptProps {
  readonly title?: string;
  /** Key/value pairs, one row each. */
  readonly rows: readonly (readonly [key: string, value: string])[];
  readonly verdict: string;
}

/** Monospace key/value record, styled like a line in a decision log. */
export function DecisionReceipt({
  title = "Example decision",
  rows,
  verdict,
}: DecisionReceiptProps): ReactNode {
  return (
    <div className={styles.receipt}>
      <div className={styles.receiptHead}>
        <span className={styles.receiptTitle}>{title}</span>
        <span className={styles.verdict} data-verdict={verdict}>
          <i
            className={verdict === "deny" ? "ri-close-line" : "ri-check-line"}
            aria-hidden="true"
          />
          {verdict}
        </span>
      </div>
      <dl className={styles.receiptRows}>
        {rows.map(([key, value]) => (
          <div key={key} className={styles.receiptRow}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
