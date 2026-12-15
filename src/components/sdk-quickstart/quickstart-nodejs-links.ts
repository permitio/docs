import type { PropSidebarItemLink } from "@docusaurus/plugin-content-docs";

export const firstRow: PropSidebarItemLink[] = [
  { type: "link", href: "/category/resource", label: "Resource" },
  { type: "link", href: "/category/role", label: "Role" },
  { type: "link", href: "/category/tenant", label: "Tenant" },
  { type: "link", href: "/category/user", label: "User" },
  { type: "link", href: "/sdk/nodejs/configuration", label: "Configuration" },
  { type: "link", href: "/sdk/nodejs/all-tenants", label: "All Tenants Examples" },
  { type: "link", href: "/sdk/nodejs/bulk-requests-examples", label: "Bulk Request Examples" },
  { type: "link", href: "/sdk/nodejs/container-pdp-queries", label: "Container PDP Queries" },
  {
    type: "link",
    href: "/sdk/nodejs/environment-administration",
    label: "Environment Administration",
  },
  { type: "link", href: "/sdk/nodejs/sync-policy-script/sync-policy", label: "Creating Policies" },
];
