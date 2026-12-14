// The merge gate of the dependency audit (the Dependency Audit job of ci.yml, through
// dependency-gate.sh). dependency-audit.sh reports every advisory; this fails the job only on a
// HIGH or CRITICAL one that a newer version fixes, so a pull request is never blocked by an
// advisory nobody can act on yet. The scheduled run of security.yml posts all of them to Slack.
//
// Run: node .github/scripts/audit-gate.ts <the AUDIT_REPORT_DIR dependency-audit.sh wrote>
import { type Advisory, readAuditReport } from "./security-slack.ts";

const BLOCKING_SEVERITIES: ReadonlySet<Advisory["severity"]> = new Set(["CRITICAL", "HIGH"]);

/** Encodes a value for a workflow command, as GitHub's toolkit does. */
function commandData(value: string): string {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

/** The advisories that block a merge: HIGH or CRITICAL, with a fixed version to move to. */
export function blockingAdvisories(advisories: readonly Advisory[]): Advisory[] {
  return advisories.filter(
    (advisory) => BLOCKING_SEVERITIES.has(advisory.severity) && advisory.fixed !== null,
  );
}

/**
 * Reads the audit reports in `dir` and returns the job's exit code: 0 when nothing blocks the
 * merge, 1 when an advisory does, 2 when the reports cannot be read.
 */
export async function auditGate(dir: string, log: (line: string) => void): Promise<number> {
  const report = await readAuditReport(dir);
  if (report.state !== "read") {
    const reason =
      report.state === "unreadable" ? report.reason : `the reports are ${report.state}`;
    log(`::error title=Dependency audit::${commandData(`Could not read the audit: ${reason}.`)}`);
    return 2;
  }
  const blocking = blockingAdvisories(report.advisories);
  for (const advisory of blocking) {
    const where = advisory.version ?? advisory.range ?? "an unknown version";
    const line =
      `${advisory.package} ${where}: ${advisory.ids.join(", ")} (${advisory.severity}). ` +
      `Fixed in ${advisory.fixed}.`;
    log(`::error title=Dependency audit::${commandData(line)}`);
  }
  const others = report.advisories.length - blocking.length;
  log(
    `${blocking.length} fixable HIGH or CRITICAL advisory(ies) block the merge; ` +
      `${others} other advisory(ies) are reported by the weekly run and do not.`,
  );
  if (blocking.length > 0) {
    log(
      "To fix: pnpm audit --fix=update. It updates each package within its range and lets " +
        "a fix younger than 7 days through minimumReleaseAgeExclude (pnpm-workspace.yaml).",
    );
  }
  return blocking.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (dir === undefined || dir === "") {
    console.error("Usage: node .github/scripts/audit-gate.ts <audit report directory>");
    process.exitCode = 2;
  } else {
    process.exitCode = await auditGate(dir, (line) => console.log(line));
  }
}
