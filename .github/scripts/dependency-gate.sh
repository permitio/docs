#!/usr/bin/env bash
# The Dependency Audit job of ci.yml, on every pull request and push to master:
# dependency-audit.sh lists every advisory in pnpm-lock.yaml as a warning, then
# audit-gate.ts fails the job only on a HIGH or CRITICAL advisory that a newer
# version fixes. Run it from the repository root with AUDIT_REPORT_DIR set.
#
# Exit codes: 0 nothing blocks the merge; 1 a fixable HIGH or CRITICAL advisory;
# 2 the audit did not complete.
set -euo pipefail

: "${AUDIT_REPORT_DIR:?AUDIT_REPORT_DIR must name the directory for the audit reports}"
here=$(dirname "$0")

status=0
AUDIT_ANNOTATION=warning "${here}/dependency-audit.sh" || status=$?
case ${status} in
0) exit 0 ;;
1) exec node "${here}/audit-gate.ts" "${AUDIT_REPORT_DIR}" ;;
*) exit "${status}" ;;
esac
