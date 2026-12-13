# Permit.io Docs Website

This repository holds the source of the Permit.io docs site, [docs.permit.io](https://docs.permit.io),
built with [Docusaurus 3](https://docusaurus.io/).

## Quick start

You need Node.js 24 (the version in `.nvmrc`) and npm 11.

```sh
npm ci           # install the locked dependencies
npm start        # dev server on http://localhost:3000, with hot reload
npm run build    # production build into build/, with the link, route and sidebar checks
npm run serve    # serve build/ locally
npm run lint     # ESLint, at zero warnings
```

## Writing docs

- Docs live in `docs/`, as `.mdx` (Markdown with React) or `.md` files.
- The sidebars are configured in `sidebars.js`.
- [CONTRIBUTING.md](CONTRIBUTING.md) covers the local setup, the checks before a commit and the
  review process; [STYLE_GUIDE.md](STYLE_GUIDE.md) covers voice, page structure and components.

## Deploy

Netlify builds a deploy preview for every pull request, and deploys `master` to
[docs.permit.io](https://docs.permit.io) on every merge.

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md).
