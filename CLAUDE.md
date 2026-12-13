# CLAUDE.md

Rules for anyone, human or agent, changing this repository. README.md has the commands and
CONTRIBUTING.md the full setup; STYLE_GUIDE.md and DESIGN.md govern content and design.

## This repository is public

Everything committed here, and every PR title, body and comment, is public. Never write internal
hostnames, private repository names, customer names, or secrets. Code samples use placeholders
such as `<YOUR_API_KEY>`, never a real key.

## Commands

- Install: `npm ci` (Node.js 24 from `.nvmrc`, npm 11).
- Build and check: `npm run build`. It runs the redirect, relative-link and private-path checks,
  the Docusaurus build, the link and anchor check, and the route and sidebar checks. Netlify runs
  the same build on every pull request.
- Lint: `npm run lint` (ESLint at zero warnings) and `prek run --all-files` (every hook in
  `.pre-commit-config.yaml`, as the `prek` job of CI runs them).
- Dependency audit: `.github/scripts/dependency-audit.sh` (npm audit and osv-scanner over
  `package-lock.json`).

## Dependencies

- npm only, with `package-lock.json` committed. Install with `npm ci`.
- `.npmrc` holds new versions back for 7 days (`min-release-age=7`); a security fix may skip the
  wait with `--min-release-age=0`.
- Fix a vulnerable transitive dependency by upgrading what pulls it in. Use `overrides` in
  `package.json` only when there is no other route, and say why in the PR.
- All `@docusaurus/*` packages stay on one version.

## Workflows

Every action is pinned to a full commit SHA with its version in a comment, every checkout sets
`persist-credentials: false`, and every workflow starts from `permissions: contents: read`.
actionlint and zizmor must pass (`prek run --all-files`).
