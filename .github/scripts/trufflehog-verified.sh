#!/usr/bin/env bash
# Scans the git history of the repository in the working directory with TruffleHog
# and keeps only verified secrets: candidates TruffleHog confirmed still work by
# authenticating with them at their provider. Each candidate it finds is sent to
# its provider, which may log a failed sign-in.
#
# With HEAD_COMMIT set, it scans only the commits a pull request or a push adds:
# SINCE_COMMIT..HEAD_COMMIT, as git log reads it, or every commit HEAD_COMMIT
# reaches when SINCE_COMMIT is empty or all zeros (a push that creates a branch).
# Without it, the whole history.
#
# The log of a public repository's run is public, so it gets only how many secrets
# TruffleHog verified and which detectors found them. Where each one is goes to the
# file LOCATIONS_FILE names, which stays on the runner: one line per secret, with its
# detector, TruffleHog's redacted form of it when the detector has one, its file,
# line and commit. To see it, run the script in a clone with
# LOCATIONS_FILE=/dev/stdout. Nothing prints the secret:
# TruffleHog's Raw, RawV2 and SecretParts fields are not read. The results are
# reported whatever TruffleHog's exit code, before it picks this script's.
#
# When GITHUB_OUTPUT is set, the step output `verified` gets how many secrets
# TruffleHog verified, once its results are read, so security.yml's weekly Slack
# message can tell a working secret from a scan that did not complete.
#
# Exit codes: 0 no verified secret; 1 a verified secret; 2 the scan did not complete,
# LOCATIONS_FILE is not set, the range is not one git can read or holds no commit,
# or TruffleHog's results are not JSON lines.
set -euo pipefail

did_not_complete() {
  echo "::error title=TruffleHog scan did not complete::$1"
  exit 2
}

if [[ -z ${LOCATIONS_FILE:-} ]]; then
  did_not_complete "LOCATIONS_FILE is not set. It names the file that gets where each verified secret is."
fi
: >"${LOCATIONS_FILE}"

NO_COMMIT=0000000000000000000000000000000000000000
commit_id() {
  if [[ ! ${2} =~ ^[0-9a-f]{40}$ ]]; then
    did_not_complete "$1 is '${2}', not a commit id."
  fi
}

range_args=()
if [[ -n ${HEAD_COMMIT:-} ]]; then
  commit_id HEAD_COMMIT "${HEAD_COMMIT}"
  range=${HEAD_COMMIT}
  if [[ -n ${SINCE_COMMIT:-} && ${SINCE_COMMIT} != "${NO_COMMIT}" ]]; then
    commit_id SINCE_COMMIT "${SINCE_COMMIT}"
    range="${SINCE_COMMIT}..${HEAD_COMMIT}"
    range_args+=("--since-commit=${SINCE_COMMIT}")
  fi
  range_args+=("--branch=${HEAD_COMMIT}")
  # Like gitleaks, TruffleHog would scan nothing and pass on a range git cannot read.
  if ! commits=$(git rev-list --count "${range}" 2>/dev/null); then
    did_not_complete "git cannot read the range ${range}."
  fi
  if ((commits == 0)); then
    did_not_complete "The range ${range} holds no commit."
  fi
  echo "Scanning ${commits} commit(s): ${range}"
elif [[ -n ${SINCE_COMMIT:-} ]]; then
  did_not_complete "SINCE_COMMIT is set without HEAD_COMMIT, the end of the range."
fi

results=$(mktemp)
log=$(mktemp)
status=0
# The ${a[@]+...} form keeps bash 3.2 (macOS) from calling an empty array unbound.
trufflehog git "file://${PWD}" ${range_args[@]+"${range_args[@]}"} --results=verified --json \
  --no-update --fail --fail-on-scan-errors >"${results}" 2>"${log}" || status=$?

# The log is JSON lines. Its errors say why a scan did not complete.
jq -rR 'fromjson? | select(.level == "error") | "TruffleHog: \(.msg): \(.error // "")"' "${log}"
finished=$(jq -rR 'fromjson? | select(.msg == "finished scanning") | "\(.chunks) chunks, \(.bytes) bytes"' "${log}")

if ! verified=$(jq -s length "${results}" 2>/dev/null); then
  did_not_complete "TruffleHog exited ${status}, and its results are not JSON lines."
fi
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  echo "verified=${verified}" >>"${GITHUB_OUTPUT}"
fi

if ((verified > 0)); then
  jq -rs '
    def data: gsub("%"; "%25") | gsub("\r"; "%0D") | gsub("\n"; "%0A");
    "::error title=TruffleHog verified secrets::"
      + ("TruffleHog verified \(length) secret(s) that still work, found by \([.[].DetectorName] | unique | join(", ")). "
        + "Where each one is stays out of this public log: run LOCATIONS_FILE=/dev/stdout "
        + ".github/scripts/trufflehog-verified.sh in a clone to see it. Revoke each one where it was "
        + "issued: removing it from the code does not, as it stays in the history." | data)
  ' "${results}"
  jq -r '
    def line: tostring | gsub("[\r\n]"; " ");
    (.SourceMetadata.Data.Git // {}) as $git
    | (.Redacted // "") as $redacted
    | "• \(.DetectorName | line)"
      + (if $redacted == "" then "" else " (\($redacted | line))" end)
      + ": \($git.file // "unknown file" | line), line \($git.line // 0 | line),"
      + " commit \(($git.commit // "unknown")[0:12] | line)"
  ' "${results}" >"${LOCATIONS_FILE}"
fi

case ${status} in
0)
  if ((verified > 0)); then
    exit 1
  fi
  if [[ -z ${finished} ]]; then
    did_not_complete "TruffleHog exited 0 without logging that it finished scanning."
  fi
  echo "TruffleHog found no verified secret in ${finished}."
  exit 0
  ;;
183)
  if ((verified == 0)); then
    did_not_complete "TruffleHog exited 183, as it does on a verified secret, but printed no result."
  fi
  exit 1
  ;;
*) did_not_complete "TruffleHog exited ${status}." ;;
esac
