import type { ReactNode } from "react";
import DiagramFrame, { DecisionReceipt } from "./DiagramFrame";
import StageFlow, { type Stage } from "./StageFlow";

// Ported from the www.permit.io website's decision-flow diagram. Each
// stage title links to the docs page that explains that step.
const STAGES: readonly Stage[] = [
  {
    art: "identityBadge",
    title: "Identity",
    body: "A user, service, or AI agent, authenticated by your identity provider.",
    to: "/authentication/permit-and-authentication",
  },
  {
    art: "requestParcel",
    title: "Request",
    body: "Your code asks: can this identity perform this action on this resource?",
    to: "/how-to/enforce-permissions/check",
  },
  {
    art: "pdp",
    title: "Policy decision point",
    body: "Runs in your VPC next to your services and evaluates policy with OPA or Cedar.",
    to: "/concepts/pdp/overview",
  },
  {
    art: "decisionToken",
    title: "Decision",
    body: "Allow or deny, returned to your code. The decision log records why.",
    to: "/how-to/use-audit-logs/debug-mode",
  },
  {
    art: "auditLog",
    title: "Audit",
    body: "Every decision is logged and can be forwarded to your logging stack or SIEM.",
    to: "/how-to/use-audit-logs/types-and-filtering",
  },
];

interface Props {
  readonly className?: string;
  /** Shows the example decision log entry under the flow. */
  readonly showExample?: boolean;
}

export default function DecisionFlowDiagram({ className, showExample = true }: Props): ReactNode {
  return (
    <DiagramFrame
      className={className}
      label="How a permission decision is made"
      caption="The same five steps apply whether the caller is a person clicking a button or an agent calling a tool. Only the identity changes."
    >
      <StageFlow stages={STAGES} />

      {showExample && (
        <DecisionReceipt
          title="Example decision log entry"
          verdict="allow"
          rows={[
            ["user", "john@permit.io"],
            ["action", "read"],
            ["resource", "document:q3-report  (tenant: default)"],
            [
              "reason",
              "john@permit.io has the viewer role in tenant default, and viewer can read document",
            ],
            ["decided by", "PDP in your VPC"],
          ]}
        />
      )}
    </DiagramFrame>
  );
}
