// Section sidebars. Each backs one navbar tab (docusaurus.config.ts, type: docSidebar),
// so the active tab follows the page's sidebar. Every listed doc belongs to exactly
// one sidebar; scripts/sidebar-coverage.mts enforces that at the gate. Doc IDs and
// slugs never change here, so moving items between sidebars cannot move a URL.
/* oxlint-disable max-lines -- One object lists every page of every sidebar: splitting it
   would not make it shorter. */
import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  getStarted: [
    {
      type: "doc",
      id: "quickstart",
    },
    {
      type: "category",
      label: "Start Quickly",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "Walkthroughs",
          link: {
            type: "doc",
            id: "overview/walkthroughs-intro",
          },
          items: [
            "overview/configure-your-first-rbac-policy",
            "overview/use-the-permit-api-and-sdk",
            "overview/sync-your-first-user-with-sdk",
            "overview/perform-policy-check-with-cloud-pdp",
            "overview/local-authorization-microservice",
            "overview/setup-attribute-based-access-control",
            "overview/create-a-rebac-policy",
            "overview/sync-applications-data",
            "overview/advanced-authorization-queries",
            "overview/access-requests-and-approvals",
          ],
        },
        {
          type: "doc",
          id: "getting-started/ai-support",
          label: "Get AI Support",
        },
        {
          type: "doc",
          id: "getting-started/slack-support",
          label: "Get Support on Slack",
        },
      ],
    },
    {
      type: "category",
      label: "Quick Start Guide",
      collapsible: false,
      collapsed: false,
      className: "category-as-header",
      items: [
        {
          type: "doc",
          id: "quick-start/fastapi",
          label: "FastAPI",
        },
        {
          type: "doc",
          id: "quick-start/django",
          label: "Django",
        },
        {
          type: "doc",
          id: "quick-start/flask",
          label: "Flask",
        },
        {
          type: "doc",
          id: "quick-start/nextjs",
          label: "Next.js",
        },
        {
          type: "doc",
          id: "quick-start/nest",
          label: "NestJS",
        },
        {
          type: "doc",
          id: "quick-start/express",
          label: "Express.js",
        },
        {
          type: "doc",
          id: "quick-start/gin",
          label: "Gin",
        },
        {
          type: "doc",
          id: "quick-start/spring-boot",
          label: "Spring Boot",
        },
        {
          type: "doc",
          id: "quick-start/aspnet",
          label: "ASP.NET",
        },
        {
          type: "doc",
          id: "quick-start/rails",
          label: "Rails",
        },
      ],
    },
  ],
  concepts: [
    {
      type: "category",
      label: "Concepts",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "Conceptual Guides",
          items: [
            "overview/how-does-it-work",
            "overview/why-permit",
            "concepts/differentiator-checklist",
            "how-to/build-policies/policy-basics",
            "overview/glossary",
            "how-to/SDLC/modeling-implementation-components",
            "concepts/control-plane-and-data-plane",
          ],
        },
        {
          type: "category",
          label: "The Policy Decision Point (PDP)",
          link: {
            type: "doc",
            id: "concepts/pdp/overview",
          },
          items: [
            "concepts/pdp/configuration",
            "concepts/pdp/cloud-pdp-capabilities",
            "concepts/pdp/cloud-pdp-benchmarks",
            {
              type: "category",
              label: "Nexus PDP",
              link: {
                type: "doc",
                id: "concepts/pdp/nexus-pdp",
              },
              items: [
                "concepts/pdp/nexus-pdp-architecture",
                "concepts/pdp/nexus-pdp-how-it-works",
                "concepts/pdp/nexus-pdp-feature-parity",
                "concepts/pdp/nexus-pdp-deployment",
                "concepts/pdp/nexus-pdp-offline-mode",
                "concepts/pdp/nexus-pdp-configuration",
                "concepts/pdp/nexus-pdp-benchmarks",
              ],
            },
          ],
        },
        {
          type: "category",
          label: "Best Practices",
          link: {
            type: "doc",
            id: "overview/best-practices",
          },
          items: [
            "how-to/ownership",
            "concepts/multi-tenant-authorization",
            {
              // Lives in the modeling sidebar (ABAC); linked here, not listed twice.
              type: "link",
              label: "Time Based Role Example",
              href: "/how-to/build-policies/abac/time-based-role",
            },
          ],
        },
      ],
    },
  ],
  modeling: [
    {
      type: "category",
      label: "Model Policies",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        "how-to/build-policies/overview",
        {
          type: "category",
          label: "Roles (RBAC)",
          link: {
            type: "doc",
            id: "how-to/build-policies/rbac/overview",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "how-to/build-policies/rbac",
            },
            {
              type: "category",
              label: "API Examples",
              items: [
                {
                  type: "autogenerated",
                  dirName: "api/rbac",
                },
              ],
            },
          ],
        },
        {
          type: "category",
          label: "Attributes (ABAC)",
          link: {
            type: "doc",
            id: "how-to/build-policies/abac/overview",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "how-to/build-policies/abac",
            },
            {
              type: "category",
              label: "API Examples",
              items: [
                {
                  type: "autogenerated",
                  dirName: "api/working-with-abac",
                },
              ],
            },
          ],
        },
        {
          type: "category",
          label: "Relationships (ReBAC)",
          link: {
            type: "doc",
            id: "how-to/build-policies/rebac/overview",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "how-to/build-policies/rebac",
            },
            {
              type: "category",
              label: "Groups",
              items: [
                {
                  type: "doc",
                  id: "api/rebac/groups/groups-ui",
                  label: "Groups UI",
                },
                {
                  type: "doc",
                  id: "api/rebac/groups/groups",
                  label: "Groups API",
                },
              ],
            },
            {
              type: "category",
              label: "API Examples",
              items: ["api/rebac/rebac-api-calls"],
            },
          ],
        },
        {
          type: "category",
          label: "Policy as Code (PBAC)",
          link: {
            type: "doc",
            id: "integrations/gitops/custom_policy",
          },
          items: [
            {
              type: "doc",
              label: "Manage Policies",
              id: "integrations/gitops/overview",
            },
            "integrations/gitops/custom_policy",
          ],
        },
        {
          type: "category",
          label: "Examples",
          link: {
            type: "generated-index",
            slug: "/category/learn-by-example",
            title: "Learn by Example",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "modeling",
            },
          ],
        },
      ],
    },
  ],
  enforce: [
    {
      type: "category",
      label: "Enforce Permissions",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        "how-to/enforce-permissions/check",
        "how-to/enforce-permissions/bulk-check",
        "how-to/enforce-permissions/data-filtering",
        {
          type: "category",
          label: "URL-based enforcement",
          items: [
            "how-to/enforce-permissions/url-mapping/url-mapping-check",
            "how-to/enforce-permissions/url-mapping/regex-url-mapping-check",
            "how-to/enforce-permissions/url-mapping/fetching-jwks",
            "how-to/enforce-permissions/url-mapping/configuring-jwks",
          ],
        },
        {
          type: "category",
          label: "Permission Queries",
          items: [
            "how-to/enforce-permissions/list-role-assignments",
            "how-to/enforce-permissions/user-permissions",
            "how-to/enforce-permissions/all-tenants-check",
            "how-to/enforce-permissions/authorized-users",
          ],
        },
        {
          type: "doc",
          label: "Frontend",
          id: "integrations/feature-flagging/casl",
        },
        {
          // The PDP overview lives in the concepts sidebar; linked here, not listed twice.
          type: "link",
          label: "Policy Decision Point (PDP)",
          href: "/concepts/pdp/overview",
        },
      ],
    },
    {
      type: "category",
      label: "Work with Data",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "Users and Identities",
          items: [
            "how-to/sync-users",
            {
              type: "doc",
              label: "JWTs",
              id: "authentication/your-authentication",
            },
            {
              type: "doc",
              label: "SCIM",
              id: "integrations/SCIM/SCIM_overview",
            },
          ],
        },
        {
          type: "category",
          label: "Custom Data",
          items: [
            "how-to/manage-data/loading-data",
            "how-to/manage-data/use-external-data-source",
            "how-to/manage-data/local-facts-uploader",
            "how-to/manage-data/pdp-data-settings",
            "how-to/bulk-operations",
          ],
        },
      ],
    },
  ],
  aiAgents: [
    // The gateway is the entry point most readers want first: it is the
    // product they deploy in front of their MCP servers.
    {
      type: "category",
      label: "Permit MCP Gateway",
      className: "category-as-header",
      collapsed: false,
      collapsible: false,
      items: [
        "permit-mcp-gateway/index",
        "permit-mcp-gateway/quickstart",
        "permit-mcp-gateway/overview",
        "permit-mcp-gateway/guide",
        "permit-mcp-gateway/platform",
        "permit-mcp-gateway/managing-humans-and-agents",
        "permit-mcp-gateway/host-setup",
        "permit-mcp-gateway/authentication-methods",
        "permit-mcp-gateway/consent-service",
        "permit-mcp-gateway/audit-logs",
        "permit-mcp-gateway/architecture",
        "permit-mcp-gateway/human-in-the-loop",
        {
          type: "category",
          label: "HTTP Egress Proxy",
          link: { type: "doc", id: "permit-mcp-gateway/http-egress-proxy/index" },
          items: [
            "permit-mcp-gateway/http-egress-proxy/quickstart",
            "permit-mcp-gateway/http-egress-proxy/cli",
            "permit-mcp-gateway/http-egress-proxy/egress-rules",
            "permit-mcp-gateway/http-egress-proxy/credentials",
            "permit-mcp-gateway/http-egress-proxy/authorization",
            "permit-mcp-gateway/http-egress-proxy/connecting-agents",
            "permit-mcp-gateway/http-egress-proxy/security",
          ],
        },
        "permit-mcp-gateway/permit-integration",
        "permit-mcp-gateway/advanced-features",
        "permit-mcp-gateway/enterprise-deployment",
        "permit-mcp-gateway/on-prem-installation",
        {
          type: "category",
          label: "Usage Examples and Demos",
          link: {
            type: "generated-index",
            slug: "/permit-mcp-gateway/demos",
            title: "Usage Examples and Demos",
            description:
              "Step-by-step demos showing how to use Permit MCP Gateway to enforce trust-based access control on real MCP servers.",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "permit-mcp-gateway/demos",
            },
          ],
        },
      ],
    },
    // Use case that combines the gateways and the Permit platform for fleets
    // of AI coding agents.
    {
      type: "category",
      label: "Software Factory Security",
      className: "category-as-header",
      collapsed: false,
      collapsible: false,
      items: [
        "software-factory-security/index",
        "software-factory-security/reference-architecture",
        "software-factory-security/rollout",
        "software-factory-security/policies",
        "software-factory-security/compliance",
      ],
    },
    {
      type: "category",
      label: "AI Security",
      className: "category-as-header",
      collapsed: false,
      collapsible: false,
      items: [
        "ai-security/framework",
        {
          type: "category",
          label: "Integrations",
          items: [
            "ai-security/integrations/langchain",
            "ai-security/integrations/langflow",
            "ai-security/integrations/pydantic-ai",
            "ai-security/integrations/mongodb-rag",
            "ai-security/integrations/openai-prompt-filtering",
          ],
        },
        "integrations/permit-mcp/connect-your-workspace",
        {
          type: "category",
          label: "Access Request MCP",
          items: [
            "ai-security/access-request-mcp/overview",
            "ai-security/access-request-mcp/implementation-guide",
            "ai-security/access-request-mcp/food-ordering-demo-example",
          ],
        },
        "integrations/permit-mcp/overview",
      ],
    },
  ],
  sdks: [
    {
      type: "category",
      label: "SDKs",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "NodeJS",
          link: {
            type: "doc",
            id: "sdk/nodejs/quickstart-nodejs",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/nodejs",
            },
          ],
        },
        {
          // Both guides live in other sidebars; linked here, not listed twice.
          type: "category",
          label: "JavaScript in the Browser",
          items: [
            {
              type: "link",
              label: "Elements SDK",
              href: "/embeddable-uis/embedding-elements",
            },
            {
              type: "link",
              label: "UI Permissions SDK",
              href: "/integrations/feature-flagging/casl",
            },
          ],
        },
        {
          type: "category",
          label: "Python",
          link: {
            type: "doc",
            id: "sdk/python/quickstart_python_sync",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/python",
            },
          ],
        },
        {
          type: "category",
          label: "Golang",
          link: {
            type: "doc",
            id: "sdk/golang/quickstart-golang",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/golang",
            },
            {
              type: "link",
              label: "API reference (pkg.go.dev)",
              href: "https://pkg.go.dev/github.com/permitio/permit-golang/v2",
            },
          ],
        },
        {
          type: "category",
          label: ".NET",
          link: {
            type: "doc",
            id: "sdk/dotnet/quickstart-dotnet",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/dotnet",
            },
            {
              type: "link",
              label: "API reference",
              href: "https://permitio.github.io/permit-dotnet/",
            },
          ],
        },
        {
          type: "category",
          label: "Java",
          link: {
            type: "doc",
            id: "sdk/java/quickstart-java",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/java",
            },
            {
              type: "link",
              label: "API reference",
              href: "https://permitio.github.io/permit-java/",
            },
          ],
        },
        {
          type: "category",
          label: "Ruby",
          link: {
            type: "doc",
            id: "sdk/ruby/quickstart-ruby",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/ruby",
            },
            {
              type: "link",
              label: "API reference",
              href: "https://permitio.github.io/permit-ruby/",
            },
          ],
        },
        {
          type: "category",
          label: "PHP",
          link: {
            type: "doc",
            id: "sdk/php/quickstart-php",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/php",
            },
            {
              type: "link",
              label: "API reference",
              href: "https://permitio.github.io/permit-php/",
            },
          ],
        },
        {
          type: "doc",
          id: "sdk/kotlin/quickstart-kotlin",
          label: "Kotlin",
        },
        {
          type: "category",
          label: "Erlang",
          link: {
            type: "doc",
            id: "sdk/erlang/quickstart-erlang",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/erlang",
            },
            {
              type: "link",
              label: "API reference",
              href: "https://permitio.hexdocs.pm/",
            },
          ],
        },
        {
          type: "category",
          label: "C++",
          link: {
            type: "doc",
            id: "sdk/cpp/quickstart-cpp",
          },
          items: [
            {
              type: "autogenerated",
              dirName: "sdk/cpp",
            },
            {
              type: "link",
              label: "API reference",
              href: "https://permitio.github.io/permit-cpp/",
            },
          ],
        },
        {
          type: "doc",
          id: "sdk/sdks-overview",
          label: "SDK Feature Parity",
        },
        {
          type: "doc",
          id: "sdk/permit-prisma-extension",
          label: "Prisma ORM",
        },
      ],
    },
    {
      type: "category",
      label: "API and CLI",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "REST API",
          link: {
            type: "doc",
            id: "api/api-with-cli",
          },
          items: [
            {
              type: "link",
              href: "https://api.permit.io/v2/redoc",
              label: "API Reference",
            },
            {
              type: "autogenerated",
              dirName: "api/examples",
            },
            "api/background-tasks",
          ],
        },
        {
          type: "category",
          label: "API References",
          items: ["api/api-reference", "api/pdp-api-reference", "api/pdp-statistics"],
        },
        {
          type: "category",
          label: "Permit CLI",
          link: {
            type: "generated-index",
            slug: "/category/permit-cli",
            title: "Permit CLI",
          },
          items: [
            "how-to/permit-cli/permit-cli",
            "how-to/permit-cli/permit-cli-envs",
            "how-to/permit-cli/permit-cli-api",
            "how-to/permit-cli/permit-cli-pdp",
            "how-to/permit-cli/permit-cli-policy",
            "how-to/permit-cli/permit-cli-test",
            "how-to/permit-cli/permit-cli-gitops",
          ],
        },
      ],
    },
  ],
  integrations: [
    {
      type: "category",
      label: "Integrate with Authentication",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        "authentication/permit-and-authentication",
        {
          type: "category",
          link: {
            type: "doc",
            id: "authentication/auth0/permit-integration",
          },
          label: "Auth0",
          items: ["authentication/auth0/auth0-demo-app", "authentication/auth0/auth0-sync-script"],
        },
        {
          type: "category",
          label: "AWS Cognito",
          link: {
            type: "doc",
            id: "authentication/cognito/permit-integration",
          },
          items: ["authentication/cognito/cognito-demo-app"],
        },
        "authentication/stytch/permit-integration",
        "authentication/supertokens",
        "authentication/hankopermit",
        "authentication/logto",
        "integrations/SCIM/OKTA",
        "integrations/SCIM/EntraID",
      ],
    },
    {
      type: "category",
      label: "Embed Frontend Components",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        "embeddable-uis/overview",
        {
          type: "autogenerated",
          dirName: "embeddable-uis/element",
        },
        {
          type: "category",
          label: "Guides",
          items: [
            "embeddable-uis/permission-levels",
            "embeddable-uis/email-configuration-and-templates",
            "embeddable-uis/user-preview",
            "embeddable-uis/embedding-elements",
            "embeddable-uis/element-login",
            "embeddable-uis/troubleshooting",
            "embeddable-uis/upgrade-from-v0",
            "embeddable-uis/webhooks",
            "integrations/policy-engines/overview",
            {
              type: "category",
              label: "API Examples",
              link: {
                type: "doc",
                id: "api/elements/overview",
              },
              items: [
                "api/elements/operation_approval",
                "api/elements/access-requests",
                "api/elements/access-request-api",
              ],
            },
          ],
        },
      ],
    },
    {
      type: "category",
      label: "Platforms and Gateways",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "doc",
          label: "Terraform",
          id: "integrations/infra-as-code/terraform-provider",
        },
        {
          type: "doc",
          label: "n8n",
          id: "integrations/workflow-automation/n8n",
        },
        {
          type: "doc",
          label: "Strapi",
          id: "integrations/cms/strapi",
        },
        {
          type: "category",
          label: "Database-level Authorization",
          items: ["integrations/database-access-control/trino-integration"],
        },
        {
          type: "category",
          link: {
            type: "doc",
            id: "integrations/gateways/overview",
          },
          label: "Proxies & API Gateways",
          items: [
            "integrations/gateways/aws-api-gateway",
            "integrations/gateways/envoy",
            "integrations/gateways/kong",
            "integrations/gateways/mulesoft",
            "integrations/gateways/nginx",
          ],
        },
        {
          type: "category",
          label: "Git Providers",
          link: {
            type: "doc",
            id: "integrations/gitops/github",
          },
          items: ["integrations/gitops/github"],
        },
        {
          type: "category",
          label: "GraphQL",
          link: {
            type: "doc",
            id: "integrations/GraphQL/overview",
          },
          items: ["integrations/GraphQL/apollo_server"],
        },
      ],
    },
  ],
  operate: [
    {
      type: "category",
      label: "Manage the SDLC",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "Deploy",
          link: {
            type: "doc",
            id: "how-to/deploy/deploy-to-production",
          },
          items: [
            "how-to/deploy/offline-mode",
            "how-to/SDLC/CI-CD",
            {
              type: "category",
              label: "Cloud Hosts",
              link: {
                type: "generated-index",
                slug: "/category/cloud-hosts",
              },
              items: [
                {
                  type: "autogenerated",
                  dirName: "how-to/deploy/cloud-hosts",
                },
              ],
            },
            "how-to/deploy/overview",
            {
              type: "category",
              label: "On-Premises Deployment",
              link: {
                type: "generated-index",
                slug: "/category/on-prem",
              },
              items: [
                {
                  type: "autogenerated",
                  dirName: "how-to/deploy/on-prem",
                },
              ],
            },
            {
              // The PDP overview lives in the concepts sidebar; linked here, not listed twice.
              type: "link",
              label: "Policy Decision Point (PDP)",
              href: "/concepts/pdp/overview",
            },
          ],
        },
        {
          type: "category",
          label: "Test & Monitor",
          items: [
            "how-to/SDLC/authz-testing",
            {
              type: "category",
              label: "Audit Logs",
              link: {
                type: "doc",
                id: "how-to/use-audit-logs/types-and-filtering",
              },
              items: ["how-to/use-audit-logs/debug-mode", "how-to/use-audit-logs/troubleshooting"],
            },
            "how-to/use-audit-logs/logs-forwarder",
            {
              type: "doc",
              label: "Stress Test the PDP",
              id: "how-to/use-audit-logs/audit-log-replay",
            },
            {
              type: "category",
              label: "Errors Guide",
              link: {
                type: "generated-index",
                slug: "/category/errors",
              },
              items: [
                {
                  type: "autogenerated",
                  dirName: "how-to/use-audit-logs/errors",
                },
              ],
            },
            {
              type: "doc",
              id: "how-to/monitoring-pdps/monitoring-pdps",
              label: "Monitoring PDPs",
            },
          ],
        },
        {
          type: "category",
          label: "Policy Guard",
          items: ["how-to/policy-guard/policy_guard", "how-to/policy-guard/policy_guard_api"],
        },
      ],
    },
    {
      type: "category",
      label: "Account",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        {
          type: "category",
          label: "Manage Your Account",
          items: [
            {
              type: "autogenerated",
              dirName: "manage-your-account",
            },
          ],
        },
      ],
    },
    {
      type: "category",
      label: "Migrations",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: ["api/v2-migration-guide", "concepts/oss-fallback"],
    },
    {
      type: "category",
      label: "Updates and Feedback",
      collapsed: false,
      collapsible: false,
      className: "category-as-header",
      items: [
        "updates-and-feedback/changelog",
        "updates-and-feedback/roadmap",
        "updates-and-feedback/feature-requests",
        "faq",
        "status",
      ],
    },
  ],
};

export default sidebars;
