import type { ReactNode } from "react";
import DiagramFrame from "./DiagramFrame";
import StageFlow, { type Stage } from "./StageFlow";

// The request path of one MCP tool call through Permit MCP Gateway. Adapted from
// the www.permit.io website's defense-in-depth and agentic-identity diagrams;
// every label follows docs/permit-mcp-gateway/architecture.mdx, consent-service.mdx,
// permit-integration.mdx and audit-logs.mdx.
const HOPS: readonly Stage[] = [
  {
    art: "agent",
    title: "MCP client",
    body: "Cursor, Claude, or VS Code, acting for a human who signed in and set a trust level.",
    to: "/permit-mcp-gateway/consent-service",
  },
  {
    art: "mcpGateway",
    title: "Permit MCP Gateway",
    body: "Verifies the session and binds every tool call to that human and that agent.",
    to: "/permit-mcp-gateway/architecture",
  },
  {
    art: "pdp",
    title: "permit.check()",
    body: "Runs on every tool call: agent trust level, human trust ceiling, and the tool's risk.",
    to: "/permit-mcp-gateway/permit-integration",
    mono: true,
  },
  {
    art: "upstreamServer",
    title: "Upstream MCP server",
    body: "Receives only allowed calls. Upstream OAuth tokens stay with the gateway, and the server is unchanged.",
    to: "/permit-mcp-gateway/guide",
  },
  {
    art: "auditLog",
    title: "Audit log",
    body: "Every allowed or denied tool call, with the human, the agent, and the reason.",
    to: "/permit-mcp-gateway/audit-logs",
  },
];

interface Props {
  readonly className?: string;
}

export default function McpGatewayPathDiagram({ className }: Props): ReactNode {
  return (
    <DiagramFrame
      className={className}
      label="The path of one MCP tool call"
      caption="Point your MCP client at the gateway URL instead of the upstream server URL. The gateway checks and logs each call before it reaches the server."
    >
      <StageFlow stages={HOPS} />
    </DiagramFrame>
  );
}
