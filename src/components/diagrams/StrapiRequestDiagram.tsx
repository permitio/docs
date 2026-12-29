import type { ReactNode } from "react";
import DiagramFrame from "./DiagramFrame";
import StageFlow, { type Stage } from "./StageFlow";

const STAGES: readonly Stage[] = [
  {
    art: "identityBadge",
    title: "Request",
    body: "A signed-in user calls your Strapi API.",
    to: "#what-permit-decides",
  },
  {
    art: "toggles",
    title: "Strapi permissions",
    body: "Users & Permissions must allow the action first. If not, the answer is 403.",
    to: "#rbac-strapi-permission",
  },
  {
    art: "sdks",
    title: "Permit plugin",
    body: "Asks the PDP: can this user do this action on this content?",
    to: "#how-the-plugin-works",
  },
  {
    art: "pdp",
    title: "PDP",
    body: "Evaluates the policy that you edit in Permit.",
    to: "/concepts/pdp/overview",
  },
  {
    art: "requestParcel",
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
      <StageFlow stages={STAGES} />
    </DiagramFrame>
  );
}
