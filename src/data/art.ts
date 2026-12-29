// Rendered objects (static/images/art), from the same collection as www.permit.io: satin aluminium,
// ivory ceramic and graphite under one light. Rules, in short (DESIGN.md, "Rendered objects"):
// an object names its subject and never decorates; it stands beside text, not behind it; a missing
// object is left out, never drawn by hand. All of them are decorative to a screen reader, because
// the heading next to them already says the word.

interface Art {
  readonly file: string;
  /** Intrinsic size: twice the largest size it is shown at. */
  readonly width: number;
  readonly height: number;
}

const ART = {
  checkWatching: { file: "check-watching", width: 250, height: 346 },
  checkLeading: { file: "check-leading", width: 400, height: 389 },
  checkNapping: { file: "check-napping", width: 420, height: 277 },
  pdp: { file: "pdp", width: 300, height: 194 },
  pdpLight: { file: "pdp-light", width: 300, height: 194 },
  quickstart: { file: "quickstart", width: 220, height: 237 },
  mcpGateway: { file: "mcp-gateway", width: 250, height: 236 },
  elements: { file: "elements", width: 260, height: 227 },
  pdpConsole: { file: "pdp-console", width: 260, height: 226 },
  nexusPdp: { file: "nexus-pdp", width: 280, height: 159 },
  rbac: { file: "rbac", width: 300, height: 119 },
  abac: { file: "abac", width: 230, height: 244 },
  rebac: { file: "rebac", width: 260, height: 227 },
  cli: { file: "cli", width: 270, height: 210 },
  sdks: { file: "sdks", width: 250, height: 221 },
  auditLog: { file: "audit-log", width: 200, height: 233 },
  syncData: { file: "sync-data", width: 240, height: 226 },
  gitops: { file: "gitops", width: 260, height: 204 },
  identityBadge: { file: "identity-badge", width: 150, height: 178 },
  requestParcel: { file: "request-parcel", width: 160, height: 172 },
  decisionToken: { file: "decision-token", width: 190, height: 137 },
  agent: { file: "agent", width: 110, height: 236 },
  upstreamServer: { file: "upstream-server", width: 170, height: 160 },
  toggles: { file: "toggles", width: 240, height: 71 },
} as const satisfies Readonly<Record<string, Art>>;

export type ArtId = keyof typeof ART;

/**
 * Pages that carry an object at the right of their title, by route. Section starts only: a guide or
 * a reference page has none, so an object always means "a new subject starts here".
 */
export const PAGE_ART: Readonly<Record<string, ArtId>> = {
  "/quickstart": "quickstart",
  "/permit-mcp-gateway": "mcpGateway",
  "/embeddable-uis/overview": "elements",
  "/concepts/pdp/overview": "pdpConsole",
  "/concepts/pdp/nexus-pdp": "nexusPdp",
  "/how-to/build-policies/rbac/overview": "rbac",
  "/how-to/build-policies/abac/overview": "abac",
  "/how-to/build-policies/rebac/overview": "rebac",
  "/how-to/permit-cli": "cli",
  "/sdk/sdks-overview": "sdks",
  "/how-to/use-audit-logs/types-and-filtering": "auditLog",
  "/how-to/sync-users": "syncData",
  "/integrations/gitops/overview": "gitops",
};

export default ART;
