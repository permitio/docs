import type { Config, ThemeConfig } from "@docusaurus/types";
import type { Options as DocsOptions } from "@docusaurus/plugin-content-docs";
import type { Options as ThemeOptions } from "@docusaurus/theme-classic";
import type { NavbarItem, UserThemeConfig } from "@docusaurus/theme-common";
import tailwindcss from "@tailwindcss/postcss";
// Code block theme from the www.permit.io palette; contrast notes in the file.
import prismTheme from "./src/css/prism/night";
import siteLinks from "./src/data/site-links";
import nexusAnnouncement from "./src/data/announcements";
import redirects from "./redirects.mts";

// Shown when the owner flips announcements.ts's `enabled` to true, or for a
// preview deploy via DOCS_ANNOUNCEMENT=<id> (matched against the id field).
// Undefined means Docusaurus renders no announcement bar at all.
const activeAnnouncement =
  nexusAnnouncement.enabled || process.env["DOCS_ANNOUNCEMENT"] === nexusAnnouncement.id
    ? nexusAnnouncement
    : undefined;

const config: Config = {
  title: "Permit Documentation",
  stylesheets: ["https://cdn.jsdelivr.net/npm/remixicon@4.2.0/fonts/remixicon.css"],
  tagline:
    "Permit is a Fullstack Authorization as a Service, allowing you to configure policies with a no-code UI and bake in enforcement points into your application, never having to write permissions again.",
  url: "https://docs.permit.io",
  baseUrl: "/",
  // Netlify serves every page at its trailing-slash URL and 301s the bare path
  // to it. Declaring that here keeps canonical, og:url, hreflang and the sitemap
  // on the URL that answers 200, instead of on one that redirects.
  trailingSlash: true,
  onBrokenLinks: "throw",
  favicon: "logo/favicon.ico",
  organizationName: "permitio", // Usually your GitHub org/user name.
  projectName: "docs", // Usually your repo name.
  future: {
    v4: {
      removeLegacyPostBuildHeadAttribute: true,
      useCssCascadeLayers: false,
    },
    // Docusaurus Faster (@docusaurus/faster): Rspack bundles, SWC compiles and minifies the
    // JavaScript and HTML, Lightning CSS minifies the CSS, and the static pages render in
    // worker threads. Babel and webpack are no longer used, so there is no babel.config.js.
    faster: true,
  },
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: "throw",
    },
    mdx1Compat: {
      // Admonitions compat stays on: 251 legacy ":::type Title text" blocks
      // across 111 files rely on it (auto-converted to a directive [Title]
      // label). Disabling dropped ~1-27 admonitions per page on 110 pages —
      // a real content rewrite, not a mechanical fix. See PR follow-ups.
      comments: false,
      admonitions: true,
      headingIds: false,
    },
  },
  themes: ["@docusaurus/theme-mermaid"],
  presets: [
    [
      "@docusaurus/preset-classic",
      {
        gtag: {
          trackingID: "G-S2W3HZX9EZ",
          anonymizeIP: true,
        },
        docs: {
          sidebarPath: "./sidebars.ts",
          routeBasePath: "/",
          // Docusaurus appends the doc's own relative path (with its real
          // extension) natively; no more hand-built .mdx-only URL in TOC.
          editUrl: "https://github.com/permitio/docs/edit/master/",
          lastVersion: "current",
          versions: {
            current: {
              label: "2.0.0",
              path: "/",
            },
          },
        } satisfies DocsOptions,
        blog: false, // disables docusaurus blog
        theme: {
          customCss: ["./src/css/tailwind.css", "./src/css/custom.scss"],
        } satisfies ThemeOptions,
      },
    ],
  ],

  plugins: [
    ["@docusaurus/plugin-client-redirects", { redirects }],
    "docusaurus-plugin-sass",
    "docusaurus-plugin-hotjar",
    "docusaurus-plugin-image-zoom",
    function TailwindCSSPlugin() {
      return {
        name: "docusaurus-tailwindcss",
        configurePostCss(postcssOptions) {
          // Tailwind v4 adds vendor prefixes itself, and Docusaurus already runs
          // postcss-preset-env, so autoprefixer is no longer added here.
          postcssOptions.plugins.push(tailwindcss);
          return postcssOptions;
        },
      };
    },
    [
      "@inkeep/cxkit-docusaurus",
      {
        ChatButton: {
          baseSettings: {
            apiKey: "446287e718c0fd535135e7e51147a028a61120d17fd74d2f",
            primaryBrandColor: "#7b35dc",
            organizationDisplayName: "Permit",
            theme: {
              // On a phone the button is its icon alone, so that it covers less of the page. The
              // words stay in the DOM, visually hidden, as the button's accessible name.
              styles: [
                {
                  key: "pm-ask-ai",
                  type: "style",
                  value: `
                    @media (max-width: 996px) {
                      .ikp-chat-button__button { width: 48px; height: 48px; padding: 0; justify-content: center; }
                      .ikp-chat-button__avatar-content { margin: 0 !important; }
                      .ikp-chat-button__text {
                        position: absolute; width: 1px; height: 1px;
                        overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;
                      }
                    }
                  `,
                },
              ],
            },
          },
        },
        SearchBar: {
          searchSettings: {
            placeholder: "Search docs",
          },
          baseSettings: {
            apiKey: "446287e718c0fd535135e7e51147a028a61120d17fd74d2f",
            primaryBrandColor: "#7b35dc",
            organizationDisplayName: "Permit",
            theme: {
              // The trigger renders in a shadow root, so navbar CSS cannot reach
              // it; page tokens (custom properties) still inherit. It fills the
              // width _navbar.scss gives its host and shows only the icon when
              // that host is narrow (below 1440px).
              styles: [
                {
                  key: "pm-navbar-search",
                  type: "style",
                  value: `
                    .ikp-search-bar__container { min-width: 0 !important; }
                    .ikp-search-bar__container button {
                      width: 100%;
                      border-color: var(--pm-border-strong);
                      border-radius: 6px;
                      background: transparent;
                      color: var(--pm-text-muted);
                    }
                    .ikp-search-bar__text {
                      overflow: hidden;
                      color: var(--pm-text-muted);
                      font-size: 0.875rem;
                      text-overflow: ellipsis;
                      white-space: nowrap;
                    }
                    @media (max-width: 1439px) {
                      .ikp-search-bar__container button { justify-content: center; padding: 0; }
                      .ikp-search-bar__container kbd { display: none; }
                      /* Visually hidden, not display:none, so the icon-only
                         button keeps "Search docs" as its accessible name. */
                      .ikp-search-bar__text {
                        display: block !important; /* Inkeep hides it on narrow viewports */
                        position: absolute; width: 1px; height: 1px;
                        overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;
                      }
                    }
                  `,
                },
              ],
            },
          },
        },
      },
    ],
  ],

  themeConfig: {
    mermaid: {
      options: {
        // Node, line and label colours come from tokens (src/css/components/_mermaid.scss).
        fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
        themeVariables: {
          // The size .markdown p sets on the labels: Mermaid measures boxes with this one.
          fontSize: "16px",
        },
      },
    },
    zoom: {
      selector: ".markdown :not(em) > img",
    },
    hotjar: {
      // Added fake appID as variables are pulled from netlify & error without alternative
      applicationId: process.env["HOTJAR_ID"] || "1234567890",
    },
    navbar: {
      hideOnScroll: false,
      logo: {
        alt: "Permit Docs",
        // The navbar and the footer are dark in both colour modes.
        src: "logo/logo-dark.svg",
        href: "/",
        target: "_self",
        width: 110,
        height: 20,
      },
      items: [
        // Section tabs: each is backed by a sidebar in sidebars.ts, so the tab
        // stays active on every page of that section.
        ...(
          [
            ["getStarted", "Get started"],
            ["concepts", "Concepts"],
            ["modeling", "Policies"],
            ["enforce", "Enforce"],
            ["aiAgents", "AI agents"],
            ["sdks", "SDKs & API"],
            ["integrations", "Integrations"],
            ["operate", "Operate"],
          ] as const
        ).map(([sidebarId, label]): NavbarItem => ({
          type: "docSidebar",
          sidebarId,
          label,
          position: "left",
          className: "pm-nav-tab",
        })),
        {
          type: "search",
          position: "right",
          className: "pm-nav-search",
        },
        {
          label: "API reference",
          href: siteLinks.API_REFERENCE,
          position: "right",
          className: "pm-nav-link",
        },
        {
          type: "dropdown",
          label: "permit.io",
          position: "right",
          className: "pm-nav-link pm-nav-www",
          items: [
            { type: "html", value: '<span class="pm-dropdown-heading">Products</span>' },
            ...siteLinks.products.map(({ label, href }) => ({ label, href })),
            {
              type: "html",
              value: '<span class="pm-dropdown-heading">Authorization models</span>',
            },
            ...siteLinks.models.map(({ label, href }) => ({ label, href })),
            { type: "html", value: '<hr class="pm-dropdown-divider" />' },
            { label: "Pricing", href: siteLinks.PRICING },
            { label: "Trust Center", href: siteLinks.TRUST },
            { label: "Blog", href: siteLinks.BLOG },
          ],
        },
        {
          type: "html",
          position: "right",
          className: "pm-nav-icon",
          value: `<a href="${siteLinks.GITHUB}" target="_blank" rel="noopener noreferrer" aria-label="Permit on GitHub"><i class="ri-github-fill" aria-hidden="true"></i><span class="pm-nav-icon__label">GitHub</span></a>`,
        },
        {
          type: "html",
          position: "right",
          className: "pm-nav-cta",
          value: `<a href="${siteLinks.APP}" target="_blank" rel="noopener noreferrer">Open dashboard</a>`,
        },
      ],
    },
    footer: {
      // No `style: "dark"`: _footer.scss paints it from the night tokens.
      logo: {
        alt: "Permit Docs",
        // The navbar and the footer are dark in both colour modes.
        src: "logo/logo-dark.svg",
        href: "/",
        width: 110,
        height: 20,
      },
      links: [
        {
          title: "Docs",
          items: [
            { label: "Quickstart", to: "/quickstart" },
            { label: "Concepts", to: "/overview/how-does-it-work" },
            { label: "SDKs", to: "/sdk/sdks-overview" },
            { label: "API reference", href: siteLinks.API_REFERENCE },
            { label: "Changelog", to: "/updates-and-feedback/changelog" },
            { label: "Status", href: siteLinks.STATUS },
          ],
        },
        {
          title: "Products",
          items: siteLinks.products.map(({ label, href }) => ({ label, href })),
        },
        {
          title: "Resources",
          items: [
            { label: "Blog", href: siteLinks.BLOG },
            // The website has no models index page; RBAC links to the other three.
            { label: "Authorization models", href: siteLinks.models[0].href },
            { label: "Open source OPAL", href: siteLinks.OPAL },
            { label: "Videos", href: siteLinks.VIDEOS },
          ],
        },
        {
          title: "Company",
          items: [
            { label: "Trust Center", href: siteLinks.TRUST },
            { label: "Pricing", href: siteLinks.PRICING },
            { label: "Contact sales", href: siteLinks.DEMO },
            { label: "Community Slack", href: siteLinks.COMMUNITY },
            { label: "Privacy", href: siteLinks.PRIVACY },
            { label: "Terms", href: siteLinks.TERMS },
          ],
        },
      ],
      copyright: [
        `<span class="pm-footer-copyright">&copy; ${new Date().getFullYear()} Permit</span>`,
        '<ul class="pm-footer-social">',
        ...[
          ["GitHub", siteLinks.GITHUB, "ri-github-fill"],
          ["Slack", siteLinks.COMMUNITY, "ri-slack-fill"],
          ["X", siteLinks.X, "ri-twitter-x-fill"],
          ["YouTube", siteLinks.YOUTUBE, "ri-youtube-fill"],
          ["LinkedIn", siteLinks.LINKEDIN, "ri-linkedin-box-fill"],
        ].map(
          ([name, href, icon]) =>
            `<li><a href="${href}" target="_blank" rel="noopener noreferrer" aria-label="Permit on ${name}"><i class="${icon}" aria-hidden="true"></i></a></li>`,
        ),
        "</ul>",
      ].join(""),
    },
    prism: {
      theme: prismTheme,
      darkTheme: prismTheme,
      additionalLanguages: [
        "java",
        "ruby",
        "csharp",
        "groovy",
        "go",
        "hcl",
        "php",
        "bash",
        "erlang",
        "elixir",
        "cmake",
      ],
    },
    colorMode: {
      defaultMode: "light",
      disableSwitch: false,
      respectPrefersColorScheme: true,
    },
    ...(activeAnnouncement && {
      announcementBar: {
        id: activeAnnouncement.id,
        content: activeAnnouncement.content,
        backgroundColor: activeAnnouncement.backgroundColor,
        textColor: activeAnnouncement.textColor,
        isCloseable: activeAnnouncement.isCloseable,
      },
    }),
  } satisfies UserThemeConfig & ThemeConfig,
};

export default config;
