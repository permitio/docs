// scripts/route-inventory.mts
// Baseline: node scripts/route-inventory.mts --write
// Check:    node scripts/route-inventory.mts --check
import fs from "node:fs";
import path from "node:path";
import redirectConfig from "#site/redirects.mts";

const BUILD = path.resolve("build");
const FIXTURE = path.resolve("tests/fixtures/route-inventory.json");
const mode = process.argv[2];

const norm = (u: string): string => (u.length > 1 ? u.replace(/\/+$/, "") : u);

// Redirect `from` paths, read from redirects.mts (the same source of truth
// checkRedirects.mts and docusaurus.config.ts use) rather than trusted to the filesystem walk
// below. On macOS/APFS (case-insensitive, case-preserving) a build can silently fold a
// redirect's declared case onto an already-existing lowercase doc directory, so the walk
// alone would miss that redirect, or record it in the wrong case. Reading redirects.mts keeps the exact case
// Netlify/CI will see.
function redirectSourcesFromConfig(): string[] {
  return redirectConfig.flatMap((r) => r.from).map(norm);
}

function builtRoutes() {
  const xml = fs.readFileSync(path.join(BUILD, "sitemap.xml"), "utf8");
  const sitemap = [...xml.matchAll(/<loc>https:\/\/docs\.permit\.io([^<]*)<\/loc>/g)].map((m) =>
    norm(m[1] || "/"),
  );
  // Client redirects emit an index.html at each `from` path, so walk the build dir too
  // (this also catches any generated page that isn't in the sitemap or the redirect config).
  const pages: string[] = [];
  (function walk(dir: string): void {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "index.html")
        pages.push(norm(`/${path.relative(BUILD, dir).split(path.sep).join("/")}`));
    }
  })(BUILD);
  return { sitemap, pages, redirects: redirectSourcesFromConfig() };
}

const { sitemap, pages, redirects } = builtRoutes();

if (mode === "--write") {
  // Dedupe case-insensitively, preferring the config's exact-case spelling for redirects,
  // so the fixture records `/reference/SDKs/Python/sync_user` (the real declared redirect)
  // rather than whatever case a case-folding macOS build happened to walk off disk.
  const byLower = new Map<string, string>();
  for (const r of [...sitemap, ...pages]) byLower.set(r.toLowerCase(), r);
  for (const r of redirects) byLower.set(r.toLowerCase(), r); // config spelling wins
  const routes = [...byLower.values()].toSorted();
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  fs.writeFileSync(FIXTURE, `${JSON.stringify(routes, null, 2)}\n`);
  console.log(`Wrote ${routes.length} routes`);
} else if (mode === "--check") {
  const baseline: string[] = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  // Compare case-insensitively: macOS builds fold case (APFS is case-insensitive but
  // case-preserving) and Netlify serves static paths case-insensitively, so a route that
  // differs from the baseline only in case still resolves in production either way.
  const routes = new Set([...sitemap, ...pages, ...redirects].map((r) => r.toLowerCase()));
  const missing = baseline.filter((r) => !routes.has(r.toLowerCase()));
  if (missing.length > 0) {
    console.error(
      `Missing ${missing.length} routes (add a redirect or restore the page):\n${missing.join(
        "\n",
      )}`,
    );
    process.exit(1);
  }
  console.log(
    `All ${baseline.length} baseline routes resolve (${routes.size - baseline.length} new).`,
  );
} else {
  console.error("Usage: --write | --check");
  process.exit(2);
}
