#!/usr/bin/env bash
# gitleaks on every commit of the history (the gitleaks job of security.yml),
# with .gitleaks.toml and .gitleaksignore. Findings do not fail it: a secret in
# the history stays there once revoked, so they go to code scanning as alerts to
# review (SARIF at $RUNNER_TEMP/gitleaks.sarif) and their number to Slack (the
# step output `findings`). It fails when gitleaks cannot scan the history.
#
# Exit codes: 0 the history was scanned; 2 it was not.
set -euo pipefail

did_not_run() {
  echo "::error title=Secret scan did not run::$1"
  exit 2
}

[[ -f .gitleaks.toml ]] || did_not_run ".gitleaks.toml is missing from the repository root."
commits=$(git rev-list --count HEAD)
if ((commits < 2)); then
  did_not_run "The clone holds ${commits} commit(s), not the history."
fi

sarif="${RUNNER_TEMP:?RUNNER_TEMP must name a directory for the SARIF report}/gitleaks.sarif"
gitleaks git --config .gitleaks.toml --redact --no-banner --exit-code 0 \
  --report-format sarif --report-path "${sarif}" || did_not_run "gitleaks exited $?."
findings=$(jq '[.runs[].results[]] | length' "${sarif}")
echo "gitleaks scanned ${commits} commits and found ${findings} finding(s)."
echo "gitleaks scanned ${commits} commits: ${findings} finding(s)." >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "findings=${findings}" >>"${GITHUB_OUTPUT:-/dev/null}"
