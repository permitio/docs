#!/usr/bin/env bash
# The ci-gate check that master's ruleset requires (the ci-gate job of ci.yml). It
# passes only when every job it needs succeeded, so a required job can never
# pass by failing, being cancelled or not running. ALLOW_SKIPPED names the jobs
# that may be skipped on this event (Dependency Review runs on pull requests
# only), separated by spaces.
#
# Usage: NEEDS_JSON='${{ toJSON(needs) }}' ALLOW_SKIPPED='job ...' ci-result.sh
# Exit codes: 0 every job succeeded; 1 a job did not; 2 the results are unreadable.
set -euo pipefail

: "${NEEDS_JSON:?NEEDS_JSON must hold the toJSON(needs) of the job}"
allowed=" ${ALLOW_SKIPPED:-} "

if ! results=$(jq -r 'to_entries[] | "\(.key) \(.value.result)"' <<<"${NEEDS_JSON}"); then
  echo "::error title=CI::Could not read the job results."
  exit 2
fi
if [[ -z ${results} ]]; then
  echo "::error title=CI::The CI job needs no job."
  exit 2
fi

failed=()
while read -r job result; do
  echo "${job}: ${result}"
  if [[ ${result} == success ]]; then
    continue
  fi
  if [[ ${result} == skipped && ${allowed} == *" ${job} "* ]]; then
    continue
  fi
  failed+=("${job} (${result})")
done <<<"${results}"

if ((${#failed[@]} > 0)); then
  joined=$(printf '%s, ' "${failed[@]}")
  echo "::error title=CI::Jobs that did not succeed: ${joined%, }"
  exit 1
fi
echo "Every job succeeded."
