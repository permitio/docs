#!/usr/bin/env bash
# Audits package-lock.json with two scanners: `npm audit` (the GitHub Advisory
# Database, what Dependabot reads) and osv-scanner (OSV.dev, which also carries
# advisories from other sources). Run it from the repository root. It reads the
# lockfile only, so it needs no `npm ci`. Both must be on PATH.
#
# Every finding is printed as an error annotation and listed in the job summary
# when GITHUB_STEP_SUMMARY is set. A clean result needs both scanners to have read
# at least one package, so a scan that silently read nothing fails.
#
# When AUDIT_REPORT_DIR is set, the scanners' reports are kept there once both
# completed: npm-audit.json, osv-scanner.json, and summary.json with how many
# packages each read. security.yml's Slack message is built from them
# (security-slack.ts). A scan that did not complete writes none. Once they are
# written, the step output `reports` is `true` when GITHUB_OUTPUT is set, so the
# message can tell reports that were never written from ones it could not download.
#
# Exit codes: 0 no finding; 1 a finding from either scanner; 2 a scanner did not
# complete, or read no package.
set -euo pipefail

LOCKFILE=package-lock.json
summary=${GITHUB_STEP_SUMMARY:-/dev/null}

did_not_complete() {
  echo "::error title=Dependency audit did not complete::$1"
  exit 2
}

if [[ ! -f ${LOCKFILE} ]]; then
  did_not_complete "${LOCKFILE} is missing from the repository root."
fi

work=$(mktemp -d)
trap 'rm -rf "${work}"' EXIT

# npm audit exits 1 both on findings and on errors, so the JSON decides which.
npm audit --package-lock-only --json >"${work}/npm.json" 2>"${work}/npm.err" || true
if ! jq -e '.metadata.dependencies.total' "${work}/npm.json" >/dev/null 2>&1; then
  did_not_complete "npm audit returned no report: $(jq -r '.error.summary // empty' \
    "${work}/npm.json" 2>/dev/null) $(tr '\n' ' ' <"${work}/npm.err")"
fi
npm_packages=$(jq '.metadata.dependencies.total' "${work}/npm.json")
npm_findings=$(jq '.metadata.vulnerabilities.total' "${work}/npm.json")
if ((npm_packages == 0)); then
  did_not_complete "npm audit read no package from ${LOCKFILE}."
fi

# osv-scanner exits 0 with no finding, 1 with findings, and anything else when it
# did not complete.
osv_status=0
osv-scanner scan source --lockfile "${LOCKFILE}" --format json \
  >"${work}/osv.json" 2>"${work}/osv.err" || osv_status=$?
if ((osv_status != 0 && osv_status != 1)); then
  did_not_complete "osv-scanner exited ${osv_status}: $(tr '\n' ' ' <"${work}/osv.err")"
fi
osv_packages=$(grep -oE 'found [0-9]+ packages' "${work}/osv.err" | grep -oE '[0-9]+' | head -1 || true)
if [[ -z ${osv_packages} || ${osv_packages} -eq 0 ]]; then
  did_not_complete "osv-scanner read no package from ${LOCKFILE}."
fi
osv_findings=$(jq '[.results[]?.packages[]?.groups[]?] | length' "${work}/osv.json")

if [[ -n ${AUDIT_REPORT_DIR:-} ]]; then
  mkdir -p "${AUDIT_REPORT_DIR}"
  cp "${work}/npm.json" "${AUDIT_REPORT_DIR}/npm-audit.json"
  cp "${work}/osv.json" "${AUDIT_REPORT_DIR}/osv-scanner.json"
  jq -n --argjson npm "${npm_packages}" --argjson osv "${osv_packages}" \
    '{npm: $npm, osv: $osv}' >"${AUDIT_REPORT_DIR}/summary.json"
  if [[ -n ${GITHUB_OUTPUT:-} ]]; then
    echo "reports=true" >>"${GITHUB_OUTPUT}"
  fi
fi

{
  echo "## Dependency audit of ${LOCKFILE}"
  echo
  echo "| Scanner | Packages read | Findings |"
  echo "|---|---|---|"
  echo "| npm audit | ${npm_packages} | ${npm_findings} |"
  echo "| osv-scanner | ${osv_packages} | ${osv_findings} |"
} >>"${summary}"
echo "npm audit: ${npm_findings} vulnerable package(s) of ${npm_packages}."
echo "osv-scanner: ${osv_findings} advisory group(s) in ${osv_packages} package(s)."

if ((npm_findings == 0 && osv_findings == 0)); then
  exit 0
fi

# One line per vulnerable package, with the advisories that reach it directly.
jq -r '
  .vulnerabilities[]
  | (.via | map(select(type == "object") | "\(.url | split("/") | last) \(.title)") | join("; ")) as $advisories
  | "::error title=npm audit \(.severity)::\(.name) \(.range)"
    + (if $advisories == "" then " (through \(.via | join(", ")))" else ": \($advisories)" end)
    + (if (.fixAvailable | type) == "object" then " Fixed by \(.fixAvailable.name) \(.fixAvailable.version)." else "" end)
' "${work}/npm.json"
jq -r '
  .results[]?.packages[]?
  | . as $p
  | .groups[]
  | "::error title=osv-scanner::\($p.package.name) \($p.package.version): \(.ids | join(", "))"
    + (if .max_severity != "" then " (CVSS \(.max_severity))" else "" end)
' "${work}/osv.json"
{
  echo
  echo "Findings are listed as annotations on this run. Upgrade the package that pulls each one in;"
  echo "use \`overrides\` in package.json only for a transitive dependency with no other route."
} >>"${summary}"
exit 1
