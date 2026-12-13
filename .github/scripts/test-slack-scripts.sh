#!/usr/bin/env bash
# Tests security-slack-message.sh and post-to-slack.sh. The message tests compare the
# text with the expected files in testdata/slack-message/; the findings case uses the
# npm audit and osv-scanner reports of package-lock.json at 7d950161 (42 advisories),
# trimmed to the fields the script reads. The post tests send to a listener on
# 127.0.0.1, never to Slack. Needs bash, jq, curl and python3.
#
# Run it from the repository root. Exit code: 0 every test passed; 1 a test failed.
set -euo pipefail

SCRIPTS=.github/scripts
DATA=${SCRIPTS}/testdata/slack-message
work=$(mktemp -d)
listener_pid=
cleanup() {
  if [[ -n ${listener_pid} ]]; then
    kill "${listener_pid}" 2>/dev/null || true
    wait "${listener_pid}" 2>/dev/null || true
  fi
  rm -rf "${work}"
}
trap cleanup EXIT

failures=0
pass() { echo "ok - $1"; }
fail() {
  echo "not ok - $1"
  failures=$((failures + 1))
}

# Runs security-slack-message.sh with the defaults below, overridden by any
# NAME=value arguments, and prints the message text.
message() {
  env REPO="permitio/docs (master)" RUN_URL=https://github.com/permitio/docs/actions/runs/1 \
    AUDIT_DIR="${DATA}/findings" AUDIT_RESULT=failure GITLEAKS_RESULT=success \
    GITLEAKS_FINDINGS=1 TRUFFLEHOG_RESULT=success "$@" \
    "${SCRIPTS}/security-slack-message.sh" | jq -r .text
}

expect_text() {
  local name=$1 expected=$2
  shift 2
  if diff -u "${expected}" <(message "$@") >"${work}/diff"; then
    pass "${name}"
  else
    fail "${name}"
    cat "${work}/diff"
  fi
}

expect_text "findings: one line per package with a HIGH/CRITICAL advisory" \
  "${DATA}/findings.txt"
expect_text "clean: the packages each scanner read" \
  "${DATA}/clean.txt" AUDIT_DIR="${DATA}/clean" AUDIT_RESULT=success
expect_text "no report: the audit did not complete" \
  "${DATA}/did-not-complete.txt" AUDIT_DIR="${work}/missing"
expect_text "npm audit only, none HIGH/CRITICAL, reserved characters escaped" \
  "${DATA}/npm-only.txt" AUDIT_DIR="${DATA}/npm-only" \
  REPO="permitio/docs (a<b&c>)" GITLEAKS_RESULT=failure GITLEAKS_FINDINGS= \
  TRUFFLEHOG_RESULT=failure

# Twelve packages with a CRITICAL advisory: ten lines, then how many more.
mkdir -p "${work}/many"
/bin/cp "${DATA}/clean/summary.json" "${DATA}/clean/npm-audit.json" "${work}/many/"
jq -n '{results: [{packages: [range(1; 13) | {
  package: {name: "pkg-\(.)", version: "1.0.0"},
  groups: [{ids: ["GHSA-\(.)"], aliases: [], max_severity: "9.8"}],
  vulnerabilities: [{id: "GHSA-\(.)", affected: [], database_specific: {}}]}]}]}' \
  >"${work}/many/osv-scanner.json"
text=$(message AUDIT_DIR="${work}/many") || true
lines=$(grep -c '^>• ' <<<"${text}" || true)
if ((lines == 10)) && grep -qx '>…and 2 more packages.' <<<"${text}" &&
  grep -qxF ">• \`pkg-1\` 1.0.0 — 1 advisory (CRITICAL worst) — no fix available" <<<"${text}"; then
  pass "more than ten packages: ten lines and a count"
else
  fail "more than ten packages: ten lines and a count"
  echo "${text}"
fi

status=0
REPO=x RUN_URL=x AUDIT_DIR=x AUDIT_RESULT=x GITLEAKS_RESULT=x \
  "${SCRIPTS}/security-slack-message.sh" >/dev/null 2>&1 || status=$?
if ((status == 2)); then pass "a missing input exits 2"; else fail "a missing input exits 2 (got ${status})"; fi

mkdir -p "${work}/broken"
/bin/cp "${DATA}/clean/summary.json" "${DATA}/clean/npm-audit.json" "${work}/broken/"
echo "not json" >"${work}/broken/osv-scanner.json"
status=0
message AUDIT_DIR="${work}/broken" >/dev/null 2>&1 || status=$?
if ((status != 0)); then pass "a report that is not JSON fails"; else fail "a report that is not JSON fails"; fi

# post-to-slack.sh against a local listener: /ok answers 200, /refuse 500.
cat >"${work}/listener.py" <<'EOF'
import http.server
import pathlib
import sys

out = pathlib.Path(sys.argv[1])


class Handler(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        (out / "path").write_text(self.path)
        (out / "type").write_text(self.headers["Content-Type"])
        (out / "body").write_bytes(body)
        self.send_response(200 if self.path.endswith("/ok") else 500)
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *args):
        pass


server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
(out / "port").write_text(str(server.server_port))
server.serve_forever()
EOF
python3 -I "${work}/listener.py" "${work}" &
listener_pid=$!
for _ in $(seq 50); do
  [[ -s ${work}/port ]] && break
  sleep 0.1
done
port=$(cat "${work}/port")
env REPO="permitio/docs (master)" RUN_URL=https://github.com/permitio/docs/actions/runs/1 \
  AUDIT_DIR="${DATA}/findings" AUDIT_RESULT=failure GITLEAKS_RESULT=success \
  GITLEAKS_FINDINGS=1 TRUFFLEHOG_RESULT=success \
  "${SCRIPTS}/security-slack-message.sh" >"${work}/payload.json"

status=0
SLACK_WEBHOOK_URL="http://127.0.0.1:${port}/services/T000/B000/ok" \
  "${SCRIPTS}/post-to-slack.sh" "${work}/payload.json" >/dev/null || status=$?
if ((status == 0)) && cmp -s "${work}/payload.json" "${work}/body" &&
  [[ $(cat "${work}/path") == /services/T000/B000/ok && $(cat "${work}/type") == application/json ]]; then
  pass "posts the payload as JSON to the webhook"
else
  fail "posts the payload as JSON to the webhook (exit ${status})"
fi

status=0
SLACK_WEBHOOK_URL="http://127.0.0.1:${port}/services/T000/B000/refuse" \
  "${SCRIPTS}/post-to-slack.sh" "${work}/payload.json" >/dev/null 2>&1 || status=$?
if ((status == 1)); then pass "a refused post exits 1"; else fail "a refused post exits 1 (got ${status})"; fi

status=0
SLACK_WEBHOOK_URL='' "${SCRIPTS}/post-to-slack.sh" "${work}/payload.json" >/dev/null || status=$?
if ((status == 2)); then pass "no webhook exits 2"; else fail "no webhook exits 2 (got ${status})"; fi

echo '{"blocks": []}' >"${work}/no-text.json"
status=0
SLACK_WEBHOOK_URL="http://127.0.0.1:${port}/services/T000/B000/ok" \
  "${SCRIPTS}/post-to-slack.sh" "${work}/no-text.json" >/dev/null || status=$?
if ((status == 2)); then pass "a payload with no text exits 2"; else fail "a payload with no text exits 2 (got ${status})"; fi

if ((failures > 0)); then
  echo "${failures} test(s) failed."
  exit 1
fi
echo "All tests passed."
