import type { ReactNode } from "react";
import Link from "@docusaurus/Link";
import DiagramFrame from "./DiagramFrame";
import styles from "./diagrams.module.scss";

/** One step of a request: a Remixicon class, a linked title and one sentence. */
interface Stage {
  readonly icon: string;
  readonly title: string;
  readonly body: string;
  readonly to: string;
  readonly highlight?: boolean;
}

const STAGES: readonly Stage[] = [
  {
    icon: "ri-user-line",
    title: "Request",
    body: "A signed-in user calls your Strapi API.",
    to: "#what-permit-decides",
  },
  {
    icon: "ri-shield-user-line",
    title: "Strapi permissions",
    body: "Users & Permissions must allow the action first. If not, the answer is 403.",
    to: "#rbac-strapi-permission",
  },
  {
    icon: "ri-plug-line",
    title: "Permit plugin",
    body: "Asks the PDP: can this user do this action on this content?",
    to: "#how-the-plugin-works",
  },
  {
    icon: "ri-scales-3-line",
    title: "PDP",
    body: "Evaluates the policy that you edit in Permit.",
    to: "/concepts/pdp/overview",
    highlight: true,
  },
  {
    icon: "ri-reply-line",
    title: "Response",
    body: "Allowed: Strapi answers. Denied: 403. No decision: 503.",
    to: "#outages",
  },
];

/** The way of a request through Strapi, the plugin and the PDP. */
export default function StrapiRequestDiagram(): ReactNode {
  return (
    <DiagramFrame
      label="How a request is decided"
      caption="Strapi can refuse a request before Permit is asked. Permit can never allow what Strapi refuses."
    >
      <ol className={styles.flow}>
        {STAGES.map(({ icon, title, body, to, highlight }) => (
          <li key={title} className={styles.flowStage} data-highlight={highlight || undefined}>
            <span className={styles.flowNode} aria-hidden="true">
              <i className={icon} />
            </span>
            <span className={styles.flowText}>
              <Link to={to} className={styles.flowTitle}>
                {title}
              </Link>
              <span className={styles.flowBody}>{body}</span>
            </span>
          </li>
        ))}
      </ol>
    </DiagramFrame>
  );
}
