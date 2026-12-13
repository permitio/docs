#!/usr/bin/env bash
# Prints the Slack payload ({"text": ...}) of a weekly Security run: the dependency
# audit's findings (packages, advisory counts, versions to upgrade to), then the
# TruffleHog and gitleaks results. A scheduled run has no pull request to comment on,
# so Slack is the only channel that reaches a person, and the message carries the
# findings rather than a verdict.
#
# Input, through the environment:
# - REPO, RUN_URL: the repository (and branch) and the run to link to.
# - AUDIT_DIR: where the audit job's artifact was downloaded. dependency-audit.sh
#   writes summary.json, npm-audit.json and osv-scanner.json there once both scanners
#   completed; with no summary.json the message says the audit did not complete.
# - AUDIT_RESULT, GITLEAKS_RESULT, TRUFFLEHOG_RESULT: the jobs' results.
# - GITLEAKS_FINDINGS: how many findings the history scan sent to code scanning.
#
# Slack's three reserved characters (&, <, >) are escaped in everything that comes
# from a scanner. Exit codes: 0 the payload printed; 2 an input is missing or a
# report is not the JSON expected.
set -euo pipefail

for name in REPO RUN_URL AUDIT_DIR AUDIT_RESULT GITLEAKS_RESULT TRUFFLEHOG_RESULT; do
  if [[ -z ${!name:-} ]]; then
    echo "::error title=Slack message not built::${name} is not set." >&2
    exit 2
  fi
done

# Slack's reserved characters, escaped in REPO (a branch name may hold them). jq,
# because bash 5.2 reads & in a ${var//pattern/replacement} as the match.
slack_repo=$(jq -rn --arg s "${REPO}" '$s | gsub("&"; "&amp;") | gsub("<"; "&lt;") | gsub(">"; "&gt;")')

# Prints the audit's lines.
audit_lines() {
  if [[ ! -f ${AUDIT_DIR}/summary.json ]]; then
    # The audit job produced no report. Say so plainly rather than rendering a
    # message that would imply a clean tree.
    echo ":warning: *${slack_repo} - weekly dependency audit did not complete*"
    echo ">Result: ${AUDIT_RESULT}. No scan report was produced, so a clean history is not evidence of a clean tree."
    echo ">${RUN_URL}"
    return
  fi
  jq -nr \
    --arg repo "${REPO}" --arg run "${RUN_URL}" \
    --slurpfile summary "${AUDIT_DIR}/summary.json" \
    --slurpfile npm "${AUDIT_DIR}/npm-audit.json" \
    --slurpfile osv "${AUDIT_DIR}/osv-scanner.json" '
    def esc: tostring | gsub("&"; "&amp;") | gsub("<"; "&lt;") | gsub(">"; "&gt;");
    # Numeric parts of a version, so versions compare as numbers ("1.10.0" > "1.9.0").
    def vkey: tostring | split("-")[0] | split(".") | map(tonumber? // 0);
    def order: {"CRITICAL": 0, "HIGH": 1, "MODERATE": 2, "LOW": 3, "UNKNOWN": 4}[.];
    def cvss: (tonumber? // 0) as $s
      | if $s >= 9 then "CRITICAL" elif $s >= 7 then "HIGH" elif $s >= 4 then "MODERATE"
        elif $s > 0 then "LOW" else "UNKNOWN" end;
    def plural($n; $one; $many): "\($n) \(if $n == 1 then $one else $many end)";

    ($summary[0]) as $packages
    # One advisory per package version and OSV group, with the lowest version above
    # the installed one that fixes it.
    | [ $osv[0].results[]?.packages[]?
        | .package as $p
        | .vulnerabilities as $vulns
        | .groups[]
        | (.ids + (.aliases // [])) as $ids
        | .max_severity as $cvss
        | [ $vulns[] | select(.id as $id | $ids | index($id)) ] as $details
        | { package: $p.name, version: $p.version, ids: $ids,
            severity: ([ $details[].database_specific.severity? // empty
                         | ascii_upcase | if . == "MEDIUM" then "MODERATE" else . end ]
                       | first // ($cvss | cvss)),
            fixed: ([ $details[].affected[]? | select(.package.name == $p.name)
                      | .ranges[]?.events[]?.fixed // empty
                      | select(vkey > ($p.version | vkey)) ] | min_by(vkey)) } ] as $osv_advisories
    # npm audit advisories that osv-scanner did not report for the same package.
    | [ $npm[0].vulnerabilities // {} | .[]
        | . as $v
        | .via[] | objects
        | { package: .name, version: null, range: $v.range,
            ids: [ .url | split("/") | last ],
            severity: (.severity | ascii_upcase), fixed: null }
        | . as $a
        | select([ $osv_advisories[] | select(.package == $a.package) | .ids[] ]
                 | index($a.ids[0]) | not) ] as $npm_advisories
    | ($osv_advisories + $npm_advisories) as $all
    | [ $all[] | select(.severity == "CRITICAL" or .severity == "HIGH") ] as $severe
    | if ($all | length) == 0 then
        ":white_check_mark: *\($repo | esc) — weekly dependency audit clean*",
        ">No known advisories in package-lock.json: npm audit read \($packages.npm) packages, osv-scanner \($packages.osv).",
        "><\($run)|View the full report>"
      else
        (if ($severe | length) > 0 then ":rotating_light:" else ":large_orange_diamond:" end
          + " *\($repo | esc) — weekly dependency audit*"),
        (if ($severe | length) > 0
          then ">*\($severe | length) HIGH/CRITICAL* of \(plural($all | length; "advisory"; "advisories"))."
          else ">\(plural($all | length; "advisory"; "advisories")), none HIGH/CRITICAL." end),
        # One line per package, the packages with a HIGH/CRITICAL advisory only when
        # there are any: a package with 30 advisories should not produce 30 lines.
        ([ (if ($severe | length) > 0 then $severe else $all end)
           | group_by(.package)[]
           | { package: .[0].package,
               versions: ([ .[].version // empty ] | unique),
               range: ([ .[].range // empty ] | first),
               count: length,
               worst: (map(.severity) | min_by(order)),
               fixed: ([ .[].fixed // empty ] | max_by(vkey)) } ] as $lines
         | ($lines[0:10][]
             | ">• `\(.package | esc)` "
               + (if (.versions | length) > 0 then (.versions | map(esc) | join(", "))
                  else "\(.range // "" | esc)" end)
               + " — \(plural(.count; "advisory"; "advisories")) (\(.worst) worst) — "
               + (if .fixed then "upgrade to `\(.fixed | esc)`" else "no fix available" end)),
           (if ($lines | length) > 10 then ">…and \(($lines | length) - 10) more packages." else empty end)),
        "><\($run)|View the full report>"
      end
  '
}

# Prints the secret scans' lines.
secret_lines() {
  if [[ ${TRUFFLEHOG_RESULT} == success ]]; then
    echo "*Secret scan:* TruffleHog found no verified secret in the history."
  else
    echo ":rotating_light: *${slack_repo} - TruffleHog: ${TRUFFLEHOG_RESULT}.* It found a working secret in the history, or did not complete; the run's log says which. Where each working secret is was posted before this message. Revoke each one where it was issued."
    echo ">${RUN_URL}"
  fi
  if [[ ${GITLEAKS_RESULT} == success ]]; then
    echo "*gitleaks:* ${GITLEAKS_FINDINGS:-0} finding(s) in code scanning to review."
  else
    echo ":warning: *gitleaks: ${GITLEAKS_RESULT}.* The history was not scanned. See ${RUN_URL}"
  fi
}

if ! audit=$(audit_lines); then
  echo "::error title=Slack message not built::The audit report in ${AUDIT_DIR} is not the JSON dependency-audit.sh writes." >&2
  exit 2
fi
secrets=$(secret_lines)
jq -n --arg text "${audit}"$'\n\n'"${secrets}" '{text: $text}'
