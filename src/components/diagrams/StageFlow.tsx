import type { CSSProperties, ReactNode } from "react";
import Link from "@docusaurus/Link";
import PageArt from "@site/src/components/art/PageArt";
import type { ArtId } from "@site/src/data/art";
import usePlayOnce from "./usePlayOnce";
import styles from "./diagrams.module.scss";

/** One step of a flow: a rendered object, a linked title and one sentence. */
export interface Stage {
  readonly art: ArtId;
  readonly title: string;
  readonly body: string;
  readonly to: string;
  /** Sets the title in monospace, for a function name. */
  readonly mono?: boolean;
}

/** The stages of one request, in order, joined by wires. */
export default function StageFlow({ stages }: { readonly stages: readonly Stage[] }): ReactNode {
  const [ref, play] = usePlayOnce<HTMLOListElement>();
  return (
    <ol ref={ref} className={styles.flow} data-play={play}>
      {stages.map(({ art, title, body, to, mono }, index) => (
        <li key={title} className={styles.flowStage} style={{ "--i": index } as CSSProperties}>
          <span className={styles.flowNode} aria-hidden="true">
            <PageArt id={art} />
          </span>
          <span className={styles.flowText}>
            <Link to={to} className={styles.flowTitle} data-mono={mono || undefined}>
              {title}
            </Link>
            <span className={styles.flowBody}>{body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
