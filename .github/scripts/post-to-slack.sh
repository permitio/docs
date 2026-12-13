#!/usr/bin/env bash
# Posts a Slack payload file ({"text": ...}) to the incoming webhook in
# SLACK_WEBHOOK_URL. The webhook goes to curl on stdin, never on its command line,
# so it does not show in the process list or a log.
#
# Usage: post-to-slack.sh <payload.json>
# Exit codes: 0 posted; 1 Slack (or the network) refused it; 2 no webhook, or the
# payload is not a JSON object with a text string.
set -euo pipefail

payload=${1:?usage: post-to-slack.sh <payload.json>}

if [[ -z ${SLACK_WEBHOOK_URL:-} ]]; then
  echo "::error title=Slack post failed::SLACK_WEBHOOK_URL is not set."
  exit 2
fi
if ! jq -e '.text | type == "string"' "${payload}" >/dev/null 2>&1; then
  echo "::error title=Slack post failed::${payload} is not a JSON object with a text string."
  exit 2
fi

status=0
printf 'url = "%s"\n' "${SLACK_WEBHOOK_URL}" |
  curl --config - --fail --silent --show-error --max-time 30 --retry 3 \
    --header "Content-Type: application/json" --data-binary "@${payload}" --output /dev/null ||
  status=$?
if ((status != 0)); then
  echo "::error title=Slack post failed::curl exited ${status}: the webhook refused the message or could not be reached."
  exit 1
fi
echo "Posted to Slack."
