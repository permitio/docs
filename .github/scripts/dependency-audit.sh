#!/usr/bin/env bash
# Audits pnpm-lock.yaml with two scanners: `pnpm audit` (the GitHub Advisory
# Database, what Dependabot reads) and osv-scanner (OSV.dev, which also carries
# advisories from other sources). Run it from the repository root. It reads the
# lockfile only, so it needs no `pnpm install`. Both must be on PATH.
#
# Every finding is printed as an annotation, an error unless AUDIT_ANNOTATION is
# `warning` (dependency-gate.sh, which decides what blocks a merge), and listed in
# the job summary when GITHUB_STEP_SUMMARY is set. A clean result needs both scanners to have read
# at least one package, so a scan that silently read nothing fails.
#
# When AUDIT_REPORT_DIR is set, the scanners' reports are kept there once both
# completed: pnpm-audit.json, osv-scanner.json, and summary.json with how many
# packages each read. security.yml's Slack message is built from them
# (security-slack.ts). A scan that did not complete writes none. Once they are
# written, the step output `reports` is `true` when GITHUB_OUTPUT is set, so the
# message can tell reports that were never written from ones it could not download.
#
# Exit codes: 0 no finding; 1 a finding from either scanner; 2 a scanner did not
# complete, or read no package.
set -euo pipefail

LOCKFILE=pnpm-lock.yaml
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
level=${AUDIT_ANNOTATION:-error}
if [[ ${level} != error && ${level} != warning ]]; then
  echo "::error title=Dependency audit did not complete::AUDIT_ANNOTATION must be error or warning."
  exit 2
fi

did_not_complete() {
  echo "::error title=Dependency audit did not complete::$1"
  exit 2
}

if [[ ! -f ${LOCKFILE} ]]; then
  did_not_complete "${LOCKFILE} is missing from the repository root."
fi

work=$(mktemp -d)
trap 'rm -rf "${work}"' EXIT

# pnpm audit exits 1 both on findings and on errors, so the JSON decides which.
pnpm audit --json >"${work}/pnpm.json" 2>"${work}/pnpm.err" || true
if ! jq -e '.metadata.totalDependencies' "${work}/pnpm.json" >/dev/null 2>&1; then
  did_not_complete "pnpm audit returned no report: $(jq -r '.error.message // empty' \
    "${work}/pnpm.json" 2>/dev/null) $(tr '\n' ' ' <"${work}/pnpm.err")"
fi
pnpm_packages=$(jq '.metadata.totalDependencies' "${work}/pnpm.json")
pnpm_findings=$(jq '.advisories | length' "${work}/pnpm.json")
if ((pnpm_packages == 0)); then
  did_not_complete "pnpm audit read no package from ${LOCKFILE}."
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
  cp "${work}/pnpm.json" "${AUDIT_REPORT_DIR}/pnpm-audit.json"
  cp "${work}/osv.json" "${AUDIT_REPORT_DIR}/osv-scanner.json"
  jq -n --argjson pnpm "${pnpm_packages}" --argjson osv "${osv_packages}" \
    '{pnpm: $pnpm, osv: $osv}' >"${AUDIT_REPORT_DIR}/summary.json"
  if [[ -n ${GITHUB_OUTPUT:-} ]]; then
    echo "reports=true" >>"${GITHUB_OUTPUT}"
  fi
fi

{
  echo "## Dependency audit of ${LOCKFILE}"
  echo
  echo "| Scanner | Packages read | Findings |"
  echo "|---|---|---|"
  echo "| pnpm audit | ${pnpm_packages} | ${pnpm_findings} |"
  echo "| osv-scanner | ${osv_packages} | ${osv_findings} |"
} >>"${summary}"
echo "pnpm audit: ${pnpm_findings} advisory(ies) in ${pnpm_packages} package(s) read."
echo "osv-scanner: ${osv_findings} advisory group(s) in ${osv_packages} package(s)."

if ((pnpm_findings == 0 && osv_findings == 0)); then
  exit 0
fi

# One line per advisory, with the versions it was found at and the fixed range.
# Scanner text is encoded for the workflow command, so a % or a line break in an
# advisory title cannot end the annotation or start another command.
jq -r --arg level "${level}" '
  def data: gsub("%"; "%25") | gsub("\r"; "%0D") | gsub("\n"; "%0A");
  def property: data | gsub(":"; "%3A") | gsub(","; "%2C");
  .advisories[]
  | "::\($level) title=\("pnpm audit \(.severity)" | property)::"
    + ("\(.module_name) " + ([.findings[]?.version] | unique | join(", "))
       + ": \(.github_advisory_id) \(.title). Fixed in \(.patched_versions)." | data)
' "${work}/pnpm.json"
jq -r --arg level "${level}" '
  def data: gsub("%"; "%25") | gsub("\r"; "%0D") | gsub("\n"; "%0A");
  .results[]?.packages[]?
  | . as $p
  | .groups[]
  | "::\($level) title=osv-scanner::"
    + ("\($p.package.name) \($p.package.version): \(.ids | join(", "))"
       + (if .max_severity != "" then " (CVSS \(.max_severity))" else "" end) | data)
' "${work}/osv.json"
{
  echo
  echo "Findings are listed as annotations on this run. Upgrade the package that pulls each one"
  echo "in; use \`overrides\` in pnpm-workspace.yaml only for a transitive dependency with no other"
  echo "route."
} >>"${summary}"
exit 1
