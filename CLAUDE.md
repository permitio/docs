# CLAUDE.md

Rules for anyone, human or agent, changing this repository. README.md has the commands and
CONTRIBUTING.md the full setup; STYLE_GUIDE.md and DESIGN.md govern content and design.

## This repository is public

Everything committed here, and every PR title, body and comment, is public. Never write internal
hostnames, private repository names, customer names, or secrets. Code samples use placeholders
such as `<YOUR_API_KEY>`, never a real key.

## Commands

- Install: `pnpm install --frozen-lockfile` (Node.js 24 from `.nvmrc`, pnpm at the version
  `packageManager` in `package.json` pins; `corepack enable` installs it).
- Build and check: `pnpm run build`. It runs the redirect, relative-link and private-path checks,
  the Docusaurus build, the link and anchor check, and the route and sidebar checks. Netlify runs
  the same build on every pull request.
- Lint, format and type checks: `prek run --all-files` runs every hook in
  `.pre-commit-config.yaml` (the lockfile check, oxlint at zero warnings, the oxfmt check, tsc,
  the workflow script tests, the ci-gate needs check, gitleaks, actionlint, zizmor, shellcheck,
  shfmt, typos), as the `prek` job of CI runs them. `_typos.toml` lists words typos must accept. `pnpm run fix` applies oxlint's fixes and oxfmt. oxfmt leaves `.mdx` pages
  and `src/sdks/` alone.
- C# samples: `pnpm run snippets:dotnet` compiles every C# sample of the docs against the `Permit`
  package (needs the .NET SDK 10). `scripts/dotnet-snippets/Snippets.csproj` is the one place of the
  package version, and `extract.mts` beside it says how a sample is read.
- Dependency audit: `.github/scripts/dependency-audit.sh` (pnpm audit and osv-scanner over
  `pnpm-lock.yaml`). The CI workflow's audit job fails only on a HIGH or CRITICAL advisory that has
  a fixed version (`dependency-gate.sh`); the weekly security workflow reports every finding to
  Slack.

## Dependencies

- pnpm only, with `pnpm-lock.yaml` committed. Install with `pnpm install --frozen-lockfile`.
- `pnpm-workspace.yaml` holds the pnpm settings (`.npmrc` gives pnpm only registry, TLS and
  authentication settings). It holds new versions back for 7 days (`minimumReleaseAge: 10080`).
  A vulnerability fix does not wait: add its exact version to `minimumReleaseAgeExclude`
  (`pnpm audit --fix=update` does it), name the advisory in the PR, and pnpm prunes the entry
  once the lockfile no longer uses that version. Dependabot's security PRs skip the wait when
  they resolve but never write that entry, so `pnpm install` (CI's prek job, Netlify) fails on
  such a PR with "lockfile entries failed verification": push the listed `name@version`
  entries to the PR. Dependencies run no install or build scripts unless `allowBuilds` sets them
  to `true`; allow one only when the site needs it, and say why in the PR.
- Dependency versions in `package.json` are exact.
- Fix a vulnerable transitive dependency by upgrading what pulls it in. Use `overrides` in
  `pnpm-workspace.yaml` only when there is no other route, and say why in the PR. An override is a
  caret range (`^x.y.z`), so `pnpm update <package>` takes the next patched release within it.
- All `@docusaurus/*` packages stay on one version.

## Workflows

Every action is pinned to a full commit SHA with its version in a comment, every checkout sets
`persist-credentials: false`, and every workflow starts from `permissions: contents: read`.
actionlint and zizmor must pass (`prek run --all-files`).

The `ci-gate` job of `ci.yml` (check name `CI`) is the check master's ruleset requires, with
Netlify's deploy preview. It needs every other job of `ci.yml` and fails unless each succeeded;
the `ci-needs` hook fails when a job is missing from its `needs`. A new CI job goes into those
`needs`, not into the ruleset.

The Slack messages of `security.yml` and `ci.yml` are posted by the
[`permitio/actions/slack-notify`](https://github.com/permitio/actions/tree/main/slack-notify)
action. To change a message, edit the `config` of its step. To try one on a branch, add
`dry-run: true` to the step's inputs: the action posts nothing, sets the message as its output
`payload`, and fails on an error in the config. Never print the `payload` of `security.yml`: its
findings would be in a public log. Remove `dry-run` before the merge; the workflow script tests
fail on it.
