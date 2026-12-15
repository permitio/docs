#!/usr/bin/env bash
# Runs the hyperlink link checker (https://github.com/untitaker/hyperlink) with the
# given arguments. Its release asset for this platform is downloaded once into
# node_modules/.cache and checked against the SHA-256 pinned here, so a replaced
# asset fails the build instead of running. Releases have prebuilt binaries for
# Linux on x86_64 (glibc 2.35 or newer) and macOS; on any other platform it stops.
#
# To update: set VERSION, then each SHA-256 from
#   gh api repos/untitaker/hyperlink/releases/tags/<version> --jq '.assets[] | .name, .digest'
#
# Exit codes: hyperlink's own; 1 the download or the checksum failed; 2 no binary
# for this platform.
set -euo pipefail

VERSION=0.3.2
case "$(uname -s)-$(uname -m)" in
Linux-x86_64)
  target=x86_64-unknown-linux-gnu
  sha256=6288d997456128908905074663b8494617798547a511185a2a9cd8b7d3e32af1
  ;;
Darwin-arm64)
  target=aarch64-apple-darwin
  sha256=f71302ed3a3b3d6da84fdb0ea6bc9da3f216434a534d52b95504c79205b7698b
  ;;
Darwin-x86_64)
  target=x86_64-apple-darwin
  sha256=a2ebc36b85248e6d4b6d2e8c93e7a6637509a3322cd2b7fa24d4cd803948fbaf
  ;;
*)
  echo "hyperlink ${VERSION} has no prebuilt binary for $(uname -s) on $(uname -m)." >&2
  echo "Build on x86_64 Linux or macOS, or skip the link check with: pnpm exec docusaurus build" >&2
  exit 2
  ;;
esac

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
bin_dir="${root}/node_modules/.cache/hyperlink-${VERSION}-${target}"
if [[ ! -x "${bin_dir}/hyperlink" ]]; then
  "${root}/.github/scripts/install-release-binary.sh" \
    "https://github.com/untitaker/hyperlink/releases/download/${VERSION}/hyperlink-${target}.tar.xz" \
    "${sha256}" "hyperlink-${target}/hyperlink" "${bin_dir}"
fi
exec "${bin_dir}/hyperlink" "$@"
