# Permit.io Docs Website

This repository holds the source of the Permit.io docs site, [docs.permit.io](https://docs.permit.io),
built with [Docusaurus 3](https://docusaurus.io/).

## Quick start

You need Node.js 24 (the version in `.nvmrc`) and pnpm, at the version `packageManager` in
`package.json` pins (`corepack enable` installs it).

```sh
pnpm install --frozen-lockfile  # install the locked dependencies
pnpm start                      # dev server on http://localhost:3000, with hot reload
pnpm run build                  # production build into build/, with the link, route and sidebar checks
pnpm run serve                  # serve build/ locally
prek run --all-files            # every check: oxlint, oxfmt, tsc, tests, workflows, secrets, typos
```

## Writing docs

- Docs live in `docs/`, as `.mdx` (Markdown with React) or `.md` files.
- The sidebars are configured in `sidebars.ts`.
- [CONTRIBUTING.md](CONTRIBUTING.md) covers the local setup, the checks before a commit and the
  review process; [STYLE_GUIDE.md](STYLE_GUIDE.md) covers voice, page structure and components.

## Deploy

Netlify builds a deploy preview for every pull request, and deploys `master` to
[docs.permit.io](https://docs.permit.io) on every merge.

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md).
