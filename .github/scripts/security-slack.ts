// Posts the Slack notices of the Security workflow (.github/workflows/security.yml) and
// the notice of a failed CI on master (the notify-gate-failure job of ci.yml).
/* oxlint-disable max-lines -- One file, so the workflows run it with Node alone, with no
   build or package. */
// Node 24 runs it as is, stripping the types: `node .github/scripts/security-slack.ts`.
// It needs no package: fetch, fs and the test runner are Node's own.
//
// SLACK_NOTICE picks the notice:
// - weekly: the weekly or manual run's results. The dependency audit's findings
//   (packages, advisory counts, versions to upgrade to), TruffleHog's result, the
//   number of gitleaks findings and the open Dependabot pull requests, with the
//   repository, branch, commit and run.
// - verified-secrets: where each secret TruffleHog verified is (detector, file, line,
//   commit, never the secret). The public log leaves that out, so Slack is the only
//   place it goes.
// - gate-failure: the ci-gate check master's ruleset requires failed on a push to master
//   (the notify-gate-failure job of ci.yml), with the commit and the run.
//
// Input, through the environment:
// - SLACK_NOTICE: weekly, verified-secrets or gate-failure.
// - SECURITY_SLACK_WEBHOOK_URL (weekly, verified-secrets) or SLACK_WEBHOOK_URL
//   (gate-failure, the ops channel): the incoming webhook,
//   https://hooks.slack.com/services/... When it is not set the notice is not posted,
//   with a warning, and the step passes. It is never printed.
// - GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SHA and GITHUB_REF_NAME
//   come from the runner.
// - weekly: AUDIT_DIR (the audit job's artifact: summary.json, pnpm-audit.json and
//   osv-scanner.json, which dependency-audit.sh writes), AUDIT_REPORTS (`true` when the
//   audit job wrote them, else empty), AUDIT_RESULT, GITLEAKS_RESULT,
//   TRUFFLEHOG_RESULT (each job's result), GITLEAKS_FINDINGS (the gitleaks job's
//   finding count) and TRUFFLEHOG_VERIFIED (how many secrets the trufflehog job
//   verified), DEPENDABOT_OPEN and DEPENDABOT_OLDEST_DAYS (the open Dependabot pull
//   requests and the oldest one's age in days, from dependabot-queue.sh). A count is
//   empty when its job or step stopped before it counted.
// - verified-secrets: LOCATIONS_FILE, which trufflehog-verified.sh writes.
// - gate-failure: GATE_RESULT, the ci-gate job's result.
//
// Exit codes: 0 posted, or nothing to post, or no webhook (a warning); 1 Slack did not
// take the notice, or the webhook secret is not a Slack webhook; 2 an input is missing or
// invalid.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const SLACK_TIMEOUT_MS = 10_000;
const SLACK_ATTEMPTS = 3;
const SLACK_RETRY_DELAY_MS = 2000;
// The longest a 429's Retry-After makes the next attempt wait.
export const SLACK_MAX_RETRY_AFTER_MS = 30_000;
const SLACK_WEBHOOK_HOST = "hooks.slack.com";
const SLACK_WEBHOOK_PATH_PREFIX = "/services/";
// Slack answers a refused post with a short code such as `invalid_token`. Any other body
// (a proxy's error page) could echo the request URL, which is the credential.
const SLACK_ERROR_CODE = /^[a-z_]{1,64}$/;
// A section's text holds at most 3000 characters.
const SECTION_MAX_CHARS = 2900;
const VALUE_MAX_CHARS = 100;
const MAX_PACKAGE_LINES = 10;

const JOB_RESULTS = ["success", "failure", "cancelled", "skipped"] as const;
export type JobResult = (typeof JOB_RESULTS)[number];

const SEVERITIES = ["CRITICAL", "HIGH", "MODERATE", "LOW", "UNKNOWN"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Advisory {
  readonly package: string;
  /** The installed version, when the scanner names a single one. */
  readonly version: string | null;
  readonly range: string | null;
  readonly ids: readonly string[];
  readonly severity: Severity;
  /** The lowest version above the installed one that fixes it, when known. */
  readonly fixed: string | null;
}

export type AuditReport =
  | { readonly state: "missing" }
  /** The audit job wrote its reports, but they are not in AUDIT_DIR. */
  | { readonly state: "not-downloaded" }
  | { readonly state: "unreadable"; readonly reason: string }
  | {
      readonly state: "read";
      readonly pnpmPackages: number;
      readonly osvPackages: number;
      readonly advisories: readonly Advisory[];
    };

export interface RunContext {
  readonly repo: string;
  readonly branch: string;
  readonly sha: string;
  readonly runUrl: string;
  readonly commitUrl: string;
}

export interface WeeklyRun {
  readonly context: RunContext;
  readonly audit: { readonly result: JobResult; readonly report: AuditReport };
  readonly gitleaks: { readonly result: JobResult; readonly findings: number | null };
  /** `verified`: how many secrets the scan verified; null when it did not count them. */
  readonly trufflehog: { readonly result: JobResult; readonly verified: number | null };
  /** Open Dependabot pull requests, and the oldest one's age; null when not counted. */
  readonly dependabot: { readonly open: number | null; readonly oldestDays: number | null };
}

export interface MrkdwnText {
  readonly type: "mrkdwn";
  readonly text: string;
}

export type Block =
  | { readonly type: "section"; readonly text: MrkdwnText }
  | { readonly type: "section"; readonly fields: readonly MrkdwnText[] }
  | { readonly type: "context"; readonly elements: readonly MrkdwnText[] };

export interface SlackPayload {
  /** The notification's text, and what clients that show no blocks show. */
  readonly text: string;
  readonly blocks: readonly Block[];
  readonly unfurl_links: false;
  readonly unfurl_media: false;
}

/** An input or a report this script cannot use; the message says which. */
export class InputError extends Error {
  override name = "InputError";
}

/** Slack did not take the notice; the message never holds the webhook. */
export class SlackPostError extends Error {
  override name = "SlackPostError";
}

const WHITESPACE_CONTROLS = /[\t\n\v\f\r\u0085\u2028\u2029]+/g;
const INVISIBLE_CHARS = /[\p{Cc}\p{Cf}]/gu;
const MRKDWN_FORMATTING = /[`*_~]/g;
const BACKTICK_LOOKALIKE = "\u2019";
const MRKDWN_LOOKALIKES: Readonly<Record<string, string>> = {
  "`": BACKTICK_LOOKALIKE,
  "*": "\u2217",
  _: "\uFF3F",
  "~": "\uFF5E",
};
const BROADCAST_MENTION = /@(channel|here|everyone)/gi;

/**
 * Untrusted text, cut at `maxChars` and kept on one line, that can neither ping nor link:
 * - line breaks and tabs become one space, so the text cannot start a line of its own;
 * - other control and format characters (bidi overrides, zero-width) are dropped;
 * - the text is cut at `maxChars` before escaping;
 * - `&`, `<` and `>` become entities, so `<!channel>` and `<url|label>` neither ping
 *   nor link;
 * - `@channel`, `@here` and `@everyone` get a zero-width space after the `@`.
 */
function inertText(value: string, maxChars: number): string {
  const visible = value.replaceAll(WHITESPACE_CONTROLS, " ").replaceAll(INVISIBLE_CHARS, "").trim();
  const chars = [...visible];
  const cut = chars.length > maxChars ? `${chars.slice(0, maxChars).join("")}…` : visible;
  return cut
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(BROADCAST_MENTION, "@\u200B$1");
}

/**
 * Makes untrusted text inert in Slack mrkdwn, as agent-security's host-created notice
 * does: {@link inertText}, and `` ` ``, `*`, `_` and `~` become lookalikes, so the text
 * cannot format itself.
 */
export function escapeMrkdwn(value: string, maxChars = VALUE_MAX_CHARS): string {
  return inertText(value, maxChars).replaceAll(
    MRKDWN_FORMATTING,
    (char) => MRKDWN_LOOKALIKES[char] ?? char,
  );
}

/**
 * Untrusted text as an inline code span: {@link inertText}, and each backtick, which
 * would close the span, becomes a lookalike. Slack does not format the text of a code
 * span, so `_`, `*` and `~` stay as they are: `string_decoder` reads as it is spelled.
 */
export function codeSpan(value: string, maxChars = VALUE_MAX_CHARS): string {
  return `\`${inertText(value, maxChars).replaceAll("`", BACKTICK_LOOKALIKE)}\``;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The lines that fit in one section, then how many were left out. */
function fitLines(lines: readonly string[], maxLines: number): string {
  const kept: string[] = [];
  let length = 0;
  for (const line of lines.slice(0, maxLines)) {
    if (length + line.length + 1 > SECTION_MAX_CHARS - 40) {
      break;
    }
    kept.push(line);
    length += line.length + 1;
  }
  const left = lines.length - kept.length;
  return left > 0 ? [...kept, `…and ${left} more.`].join("\n") : kept.join("\n");
}

// ---------------------------------------------------------------------------
// The audit reports

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function severityOf(value: string | null): Severity | null {
  const upper = value?.toUpperCase();
  const normalized = upper === "MEDIUM" ? "MODERATE" : upper;
  return SEVERITIES.find((severity) => severity === normalized) ?? null;
}

/** GitHub's CVSS bands, for an advisory with no GitHub severity. */
function severityOfCvss(score: string | null): Severity {
  const value = Number(score);
  if (!Number.isFinite(value) || value <= 0) {
    return "UNKNOWN";
  }
  if (value >= 9) {
    return "CRITICAL";
  }
  if (value >= 7) {
    return "HIGH";
  }
  return value >= 4 ? "MODERATE" : "LOW";
}

interface Version {
  readonly core: readonly number[];
  readonly prerelease: readonly string[];
}

function parseVersion(version: string): Version {
  const withoutBuild = version.split("+")[0] ?? "";
  const dash = withoutBuild.indexOf("-");
  const core = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  return {
    core: core.split(".").map((part) => Number.parseInt(part, 10) || 0),
    prerelease: dash === -1 ? [] : withoutBuild.slice(dash + 1).split("."),
  };
}

/** Semver's order of prerelease tags; a version with none is above any with one. */
function comparePrerelease(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) {
    return b.length - a.length;
  }
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a[index];
    const right = b[index];
    if (left === undefined || right === undefined) {
      return left === undefined ? -1 : 1;
    }
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      const difference = Number(left) - Number(right);
      if (difference !== 0) {
        return difference;
      }
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    } else if (left !== right) {
      return left < right ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Compares versions as semver orders them: by their numeric parts, so 1.10.0 is above
 * 1.9.0, then by prerelease, so 2.0.0-rc.1 < 2.0.0-rc.2 < 2.0.0. Build metadata is
 * ignored.
 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let index = 0; index < Math.max(left.core.length, right.core.length); index += 1) {
    const difference = (left.core[index] ?? 0) - (right.core[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

function lowest(versions: readonly string[]): string | null {
  return versions.reduce<string | null>(
    (low, version) => (low === null || compareVersions(version, low) < 0 ? version : low),
    null,
  );
}

function highest(versions: readonly string[]): string | null {
  return versions.reduce<string | null>(
    (high, version) => (high === null || compareVersions(version, high) > 0 ? version : high),
    null,
  );
}

/** One advisory per installed package version and OSV group. */
function osvAdvisories(report: unknown): Advisory[] {
  if (!isRecord(report)) {
    throw new InputError("osv-scanner.json is not a JSON object");
  }
  const advisories: Advisory[] = [];
  for (const result of records(report["results"])) {
    for (const entry of records(result["packages"])) {
      const pkg = isRecord(entry["package"]) ? entry["package"] : {};
      const name = text(pkg["name"]);
      const version = text(pkg["version"]);
      if (name === null || version === null) {
        throw new InputError("osv-scanner.json has a package with no name or version");
      }
      const details = records(entry["vulnerabilities"]);
      for (const group of records(entry["groups"])) {
        const ids = [...strings(group["ids"]), ...strings(group["aliases"])];
        const groupDetails = details.filter((detail) => ids.includes(String(detail["id"])));
        const githubSeverity = groupDetails
          .map((detail) =>
            severityOf(
              isRecord(detail["database_specific"])
                ? text(detail["database_specific"]["severity"])
                : null,
            ),
          )
          .find((severity) => severity !== null);
        const fixes = groupDetails.flatMap((detail) =>
          records(detail["affected"])
            .filter(
              (affected) => isRecord(affected["package"]) && affected["package"]["name"] === name,
            )
            .flatMap((affected) => records(affected["ranges"]))
            .flatMap((range) => records(range["events"]))
            .map((event) => text(event["fixed"]))
            .filter((fixed): fixed is string => fixed !== null)
            .filter((fixed) => compareVersions(fixed, version) > 0),
        );
        advisories.push({
          package: name,
          version,
          range: null,
          ids,
          severity: githubSeverity ?? severityOfCvss(text(group["max_severity"])),
          fixed: lowest(fixes),
        });
      }
    }
  }
  return advisories;
}

/** The one version pnpm audit found an advisory at; null when it found several or none. */
function foundVersion(advisory: Record<string, unknown>): string | null {
  const versions = new Set(
    records(advisory["findings"]).map((finding) => text(finding["version"])),
  );
  const [version, ...others] = versions;
  return others.length === 0 ? (version ?? null) : null;
}

/**
 * The lowest version that patched_versions allows above the installed one: each `>=` bound in
 * it, such as `>=1.2.3` or `>=1.2.3 <2.0.0 || >=2.1.0`. Null when it allows none, as in
 * `<0.0.0` (no fix yet).
 */
function patchedFloor(patched: string | null, version: string | null): string | null {
  if (patched === null) {
    return null;
  }
  const floors = [...patched.matchAll(/>=\s*v?(\d+(?:\.\d+)*(?:-[\w.]+)?)/g)]
    .map((match) => match[1])
    .filter((floor): floor is string => floor !== undefined)
    .filter((floor) => version === null || compareVersions(floor, version) > 0);
  return lowest(floors);
}

/** pnpm audit's advisories, each on the package it names (not the packages that pull it in). */
function pnpmAdvisories(report: unknown): Advisory[] {
  if (!isRecord(report)) {
    throw new InputError("pnpm-audit.json is not a JSON object");
  }
  const entries = isRecord(report["advisories"]) ? report["advisories"] : {};
  const advisories: Advisory[] = [];
  for (const advisory of Object.values(entries)) {
    if (!isRecord(advisory)) {
      continue;
    }
    const name = text(advisory["module_name"]);
    const id = text(advisory["github_advisory_id"]);
    if (name === null || id === null) {
      continue;
    }
    const version = foundVersion(advisory);
    advisories.push({
      package: name,
      version,
      range: text(advisory["vulnerable_versions"]),
      ids: [id],
      severity: severityOf(text(advisory["severity"])) ?? "UNKNOWN",
      fixed: patchedFloor(text(advisory["patched_versions"]), version),
    });
  }
  return advisories;
}

/**
 * The advisories of both scanners. osv-scanner's come first, since it gives the installed
 * version and the fix; pnpm audit adds the ones osv-scanner did not report for that package.
 */
export function mergeAdvisories(pnpmReport: unknown, osvReport: unknown): Advisory[] {
  const fromOsv = osvAdvisories(osvReport);
  const seen = new Set(
    fromOsv.flatMap((advisory) => advisory.ids.map((id) => `${advisory.package} ${id}`)),
  );
  const fromPnpm = pnpmAdvisories(pnpmReport).filter((advisory) => {
    const key = `${advisory.package} ${advisory.ids[0] ?? ""}`;
    const isNew = !seen.has(key);
    seen.add(key);
    return isNew;
  });
  return [...fromOsv, ...fromPnpm];
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

function isMissing(error: unknown): boolean {
  return isRecord(error) && error["code"] === "ENOENT";
}

function isPackageCount(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0;
}

/** What the audit job left in `dir`: nothing when its scan did not complete. */
export async function readAuditReport(dir: string): Promise<AuditReport> {
  let summary: unknown;
  try {
    summary = await readJson(join(dir, "summary.json"));
  } catch (error) {
    if (isMissing(error)) {
      return { state: "missing" };
    }
    return { state: "unreadable", reason: "summary.json is not JSON" };
  }
  try {
    const pnpmPackages = isRecord(summary) ? summary["pnpm"] : undefined;
    const osvPackages = isRecord(summary) ? summary["osv"] : undefined;
    // dependency-audit.sh writes the reports only when each scanner read a package.
    if (!isPackageCount(pnpmPackages) || !isPackageCount(osvPackages)) {
      throw new InputError("summary.json has no pnpm and osv package counts above 0");
    }
    const counts = { pnpmPackages, osvPackages };
    const advisories = mergeAdvisories(
      await readJson(join(dir, "pnpm-audit.json")),
      await readJson(join(dir, "osv-scanner.json")),
    );
    return { state: "read", ...counts, advisories };
  } catch (error) {
    if (error instanceof InputError) {
      return { state: "unreadable", reason: error.message };
    }
    if (error instanceof SyntaxError) {
      return { state: "unreadable", reason: "a report is not JSON" };
    }
    if (isMissing(error)) {
      return { state: "unreadable", reason: "a report file is missing" };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// The messages

const RESULT_ICON: Readonly<Record<JobResult, string>> = {
  success: ":white_check_mark:",
  failure: ":x:",
  cancelled: ":warning:",
  skipped: ":warning:",
};

const isSevere = (advisory: Advisory) =>
  advisory.severity === "CRITICAL" || advisory.severity === "HIGH";

function auditField(audit: WeeklyRun["audit"]): string {
  const { report, result } = audit;
  switch (report.state) {
    case "missing": {
      return (
        `:warning: Did not complete (job ${result}). It left no report, so a quiet ` +
        "run is not evidence of a clean lockfile."
      );
    }
    case "not-downloaded": {
      return (
        `:warning: It wrote its reports (job ${result}), but they could not be downloaded, ` +
        "so its findings are not listed here. The run's audit job has them."
      );
    }
    case "unreadable": {
      return `:warning: Its report could not be read: ${escapeMrkdwn(report.reason)}.`;
    }
    case "read": {
      const severe = report.advisories.filter(isSevere).length;
      const total = report.advisories.length;
      const read = `pnpm audit read ${report.pnpmPackages} packages, osv-scanner ${report.osvPackages}.`;
      const advisories = plural(total, "advisory", "advisories");
      if (total === 0) {
        return `:white_check_mark: No known advisory. ${read}`;
      }
      return severe > 0
        ? `:rotating_light: *${severe} HIGH/CRITICAL* of ${advisories}. ${read}`
        : `:large_orange_diamond: ${advisories}, none HIGH/CRITICAL. ${read}`;
    }
  }
}

function trufflehogField(trufflehog: WeeklyRun["trufflehog"]): string {
  const verified = trufflehog.verified ?? 0;
  if (verified > 0) {
    return (
      `:rotating_light: ${plural(verified, "secret", "secrets")} in the history still ` +
      `${verified === 1 ? "works" : "work"}. Where each one is was posted before this ` +
      "message; the run's log says if that post failed. Revoke each one where it was issued."
    );
  }
  switch (trufflehog.result) {
    case "success": {
      return ":white_check_mark: No verified secret in the history.";
    }
    case "failure": {
      return ":warning: Did not complete: the history was not scanned. The run's log says why.";
    }
    case "cancelled": {
      return ":warning: Cancelled: the history was not scanned.";
    }
    case "skipped": {
      return ":warning: Skipped: the history was not scanned.";
    }
  }
}

/**
 * The scan step sets the finding count; only the upload to code scanning runs after it,
 * so a job that failed with a count is an upload that did not finish.
 */
function dependabotField(dependabot: WeeklyRun["dependabot"]): string {
  const { open, oldestDays } = dependabot;
  if (open === null) {
    return ":grey_question: Not counted: the run says why.";
  }
  if (open === 0) {
    return ":white_check_mark: No open pull request.";
  }
  const queue = plural(open, "open pull request", "open pull requests");
  const age = oldestDays === null ? "" : `, the oldest ${plural(oldestDays, "day", "days")} old`;
  return `${oldestDays !== null && oldestDays > 7 ? ":warning:" : ":inbox_tray:"} ${queue}${age}.`;
}

function gitleaksField(gitleaks: WeeklyRun["gitleaks"]): string {
  const { result, findings } = gitleaks;
  if (findings === null) {
    return `${RESULT_ICON[result]} ${result}: the history was not scanned.`;
  }
  if (result !== "success") {
    const found = findings === 0 ? "No finding" : plural(findings, "finding", "findings");
    return (
      `:warning: ${found} in the history, but the upload to code scanning did not ` +
      `finish (job ${result}), so its alerts are not up to date.`
    );
  }
  return findings === 0
    ? ":white_check_mark: No finding in the history."
    : `:mag: ${plural(findings, "finding", "findings")} in code scanning to review.`;
}

/**
 * One line per package: its versions, advisory count, worst severity and the version
 * that fixes every advisory with a known fix, with how many have none.
 */
function packageLines(advisories: readonly Advisory[]): string[] {
  const byPackage = new Map<string, Advisory[]>();
  for (const advisory of advisories) {
    byPackage.set(advisory.package, [...(byPackage.get(advisory.package) ?? []), advisory]);
  }
  return [...byPackage.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, group]) => {
      const versions = [
        ...new Set(group.map((advisory) => advisory.version).filter((v) => v !== null)),
      ];
      const installed =
        versions.length > 0
          ? versions.map((version) => escapeMrkdwn(version)).join(", ")
          : escapeMrkdwn(group.find((advisory) => advisory.range !== null)?.range ?? "");
      const worst = group
        .map((advisory) => advisory.severity)
        .reduce((a, b) => (SEVERITIES.indexOf(a) <= SEVERITIES.indexOf(b) ? a : b));
      const fixes = group.map((advisory) => advisory.fixed).filter((f) => f !== null);
      const fixed = highest(fixes);
      const unfixed = group.length - fixes.length;
      const fix =
        fixed === null
          ? "no known fix"
          : `upgrade to ${codeSpan(fixed)}${
              unfixed > 0 ? ` (${plural(unfixed, "advisory", "advisories")} with no known fix)` : ""
            }`;
      return (
        `• ${codeSpan(name)} ${installed} — ` +
        `${plural(group.length, "advisory", "advisories")} (${worst} worst) — ${fix}`
      );
    });
}

function contextBlock(context: RunContext): Block {
  return {
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text:
          `Branch ${codeSpan(context.branch)} · ` +
          `Commit <${context.commitUrl}|${context.sha.slice(0, 7)}> · ` +
          `<${context.runUrl}|View the run>`,
      },
    ],
  };
}

/** The headline: the worst of the results, and what makes it so. */
function headline(run: WeeklyRun): { icon: string; summary: string } {
  const { report } = run.audit;
  const advisories = report.state === "read" ? report.advisories : [];
  const severe = advisories.filter(isSevere).length;
  const problems: string[] = [];
  if (severe > 0) {
    problems.push(`${severe} HIGH/CRITICAL ${severe === 1 ? "advisory" : "advisories"}`);
  } else if (advisories.length > 0) {
    problems.push(plural(advisories.length, "advisory", "advisories"));
  }
  const verified = run.trufflehog.verified ?? 0;
  if (verified > 0) {
    problems.push(plural(verified, "verified secret", "verified secrets"));
  }
  const { findings } = run.gitleaks;
  if (findings !== null && findings > 0) {
    problems.push(`${plural(findings, "gitleaks finding", "gitleaks findings")} to review`);
  }
  if (report.state === "not-downloaded") {
    problems.push("audit reports that could not be downloaded");
  }
  const incomplete =
    (report.state !== "read" && report.state !== "not-downloaded") ||
    (run.trufflehog.result !== "success" && verified === 0) ||
    findings === null;
  if (incomplete) {
    problems.push("a scan that did not complete");
  }
  const uploadFailed = findings !== null && run.gitleaks.result !== "success";
  if (uploadFailed) {
    problems.push("a gitleaks upload to code scanning that did not finish");
  }
  if (problems.length === 0) {
    return { icon: ":white_check_mark:", summary: "all clear" };
  }
  const icon =
    severe > 0 || verified > 0
      ? ":rotating_light:"
      : incomplete || uploadFailed || report.state === "not-downloaded"
        ? ":warning:"
        : ":large_orange_diamond:";
  return { icon, summary: problems.join(", ") };
}

export function buildWeeklyPayload(run: WeeklyRun): SlackPayload {
  const repo = escapeMrkdwn(run.context.repo);
  const { icon, summary } = headline(run);
  const blocks: Block[] = [
    {
      type: "section",
      text: { type: "mrkdwn", text: `${icon} *Weekly security scan of ${repo}*: ${summary}.` },
    },
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*Dependency audit*\n${auditField(run.audit)}` },
        {
          type: "mrkdwn",
          text: `*TruffleHog (verified secrets)*\n${trufflehogField(run.trufflehog)}`,
        },
        { type: "mrkdwn", text: `*gitleaks (whole history)*\n${gitleaksField(run.gitleaks)}` },
        { type: "mrkdwn", text: `*Dependabot queue*\n${dependabotField(run.dependabot)}` },
      ],
    },
  ];
  const { report } = run.audit;
  if (report.state === "read" && report.advisories.length > 0) {
    // Only the packages with a HIGH/CRITICAL advisory, when there are any: they are what
    // to fix first, and a long list would hide them.
    const severe = report.advisories.filter(isSevere);
    const shown = severe.length > 0 ? severe : report.advisories;
    const title =
      severe.length > 0
        ? "*Packages with a HIGH/CRITICAL advisory*"
        : "*Packages with an advisory*";
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${title}\n${fitLines(packageLines(shown), MAX_PACKAGE_LINES)}`,
      },
    });
  }
  blocks.push(contextBlock(run.context));
  return {
    text: `${icon} Weekly security scan of ${repo}: ${summary}.`,
    blocks,
    unfurl_links: false,
    unfurl_media: false,
  };
}

export function buildVerifiedSecretsPayload(
  context: RunContext,
  locations: readonly string[],
): SlackPayload {
  const repo = escapeMrkdwn(context.repo);
  const secrets = plural(locations.length, "secret that still works", "secrets that still work");
  const title = `TruffleHog verified ${secrets} in ${repo}.`;
  // A location line names its detector, file and commit; a file name is untrusted text.
  const lines = locations.map((line) => `• ${escapeMrkdwn(line.replace(/^•\s*/, ""), 300)}`);
  return {
    text: `:rotating_light: ${title} Revoke each one where it was issued.`,
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text:
            `:rotating_light: *${title}* Revoke each one where it was issued: removing it ` +
            "from the code does not, as it stays in the history.",
        },
      },
      { type: "section", text: { type: "mrkdwn", text: fitLines(lines, 20) } },
      contextBlock(context),
    ],
    unfurl_links: false,
    unfurl_media: false,
  };
}

/** The ci-gate check failed on master: which commit, and the run that says why. */
export function buildGateFailurePayload(context: RunContext, result: JobResult): SlackPayload {
  const repo = escapeMrkdwn(context.repo);
  const branch = escapeMrkdwn(context.branch);
  const title = `CI ${result === "failure" ? "failed" : `ended ${result}`} on ${branch} in ${repo}.`;
  return {
    text: `:x: ${title}`,
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text:
            `:x: *${title}* Every pull request now merges onto a broken ${branch}; the run ` +
            "says which job failed.",
        },
      },
      contextBlock(context),
    ],
    unfurl_links: false,
    unfurl_media: false,
  };
}

// ---------------------------------------------------------------------------
// Sending

/**
 * Only `https://hooks.slack.com/services/...` with no user, password or port, so a
 * misconfigured secret cannot send the findings anywhere else.
 */
export function parseWebhookUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const isSlackWebhook =
    url.protocol === "https:" &&
    url.host === SLACK_WEBHOOK_HOST &&
    url.pathname.startsWith(SLACK_WEBHOOK_PATH_PREFIX) &&
    url.username === "" &&
    url.password === "";
  return isSlackWebhook ? url : null;
}

export type Fetch = (url: URL, init: RequestInit) => Promise<Response>;

export interface PostOptions {
  readonly fetch: Fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly timeoutMs?: number;
}

async function slackErrorCode(response: Response): Promise<string | null> {
  try {
    const answer = await response.text();
    const body = answer.trim();
    return SLACK_ERROR_CODE.test(body) ? body : null;
  } catch {
    return null;
  }
}

/** The error's name and code only: an error's message or cause can hold the URL. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return typeof error;
  }
  const cause: unknown = error.cause;
  const code = isRecord(cause) && typeof cause["code"] === "string" ? cause["code"] : null;
  return code === null ? error.name : `${error.name} (${code})`;
}

/** A 429's Retry-After in seconds, as milliseconds up to the cap; null for any other form. */
function retryAfterMs(response: Response): number | null {
  const value = response.headers.get("retry-after")?.trim() ?? "";
  return /^\d+$/.test(value) ? Math.min(Number(value) * 1000, SLACK_MAX_RETRY_AFTER_MS) : null;
}

/**
 * Posts the payload. A 429, a 5xx, a network error and a timeout are tried again, up
 * to three attempts, waiting 2 s then 4 s, or as long as a 429's Retry-After asks (up to
 * 30 s); any other answer that is not 2xx fails at once. Slack may have taken a post it
 * answered too late, so a timeout's retry can post the notice twice.
 */
export async function postToSlack(
  webhook: URL,
  payload: SlackPayload,
  options: PostOptions,
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? SLACK_TIMEOUT_MS;
  let failure = "";
  let delayMs = SLACK_RETRY_DELAY_MS;
  for (let attempt = 1; attempt <= SLACK_ATTEMPTS; attempt += 1) {
    if (attempt > 1) {
      await options.sleep(delayMs);
    }
    delayMs = SLACK_RETRY_DELAY_MS * attempt;
    let response: Response;
    try {
      response = await options.fetch(webhook, {
        method: "POST",
        // The payload must not leave hooks.slack.com.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      failure =
        error instanceof Error && error.name === "TimeoutError"
          ? `Slack did not answer within ${timeoutMs / 1000} s`
          : `the request to Slack failed: ${describeError(error)}`;
      continue;
    }
    if (response.ok) {
      return;
    }
    const code = await slackErrorCode(response);
    failure = `Slack answered ${response.status}${code === null ? "" : ` (${code})`}`;
    if (response.status === 429) {
      delayMs = retryAfterMs(response) ?? delayMs;
    } else if (response.status < 500) {
      throw new SlackPostError(`${failure}. Check the SECURITY_SLACK_WEBHOOK_URL secret.`);
    }
  }
  throw new SlackPostError(`${failure}, after ${SLACK_ATTEMPTS} attempts.`);
}

// ---------------------------------------------------------------------------
// The step

export type Env = Readonly<Record<string, string | undefined>>;

export interface Io {
  readonly env: Env;
  readonly fetch: Fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
}

/** A workflow command's data, with the characters that would end it escaped. */
function annotation(kind: "error" | "warning", title: string, message: string): string {
  const data = message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  return `::${kind} title=${title}::${data}`;
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new InputError(`${name} is not set.`);
  }
  return value;
}

function matching(env: Env, name: string, pattern: RegExp): string {
  const value = required(env, name);
  if (!pattern.test(value)) {
    throw new InputError(`${name} is not in the expected form.`);
  }
  return value;
}

function jobResult(env: Env, name: string): JobResult {
  const value = required(env, name);
  const result = JOB_RESULTS.find((known) => known === value);
  if (result === undefined) {
    throw new InputError(`${name} is "${value}", not one of ${JOB_RESULTS.join(", ")}.`);
  }
  return result;
}

export function runContext(env: Env): RunContext {
  const server = required(env, "GITHUB_SERVER_URL");
  if (parseHttps(server) === null) {
    throw new InputError("GITHUB_SERVER_URL is not an https URL.");
  }
  const repo = matching(env, "GITHUB_REPOSITORY", /^[\w.-]+\/[\w.-]+$/);
  const runId = matching(env, "GITHUB_RUN_ID", /^\d+$/);
  const sha = matching(env, "GITHUB_SHA", /^[0-9a-f]{40}$/);
  const branch = required(env, "GITHUB_REF_NAME");
  const base = `${server.replace(/\/+$/, "")}/${repo}`;
  return {
    repo,
    branch,
    sha,
    runUrl: `${base}/actions/runs/${runId}`,
    commitUrl: `${base}/commit/${sha}`,
  };
}

function parseHttps(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** A count a job gave as an output: null when the job did not set it. */
function optionalCount(env: Env, name: string): number | null {
  const value = env[name] ?? "";
  if (value !== "" && !/^\d+$/.test(value)) {
    throw new InputError(`${name} is not a number.`);
  }
  return value === "" ? null : Number(value);
}

async function weeklyRun(env: Env, context: RunContext): Promise<WeeklyRun> {
  const findings = optionalCount(env, "GITLEAKS_FINDINGS");
  const verified = optionalCount(env, "TRUFFLEHOG_VERIFIED");
  const dependabot = {
    open: optionalCount(env, "DEPENDABOT_OPEN"),
    oldestDays: optionalCount(env, "DEPENDABOT_OLDEST_DAYS"),
  };
  const audit = { result: jobResult(env, "AUDIT_RESULT"), dir: required(env, "AUDIT_DIR") };
  const reportsWritten = env["AUDIT_REPORTS"] ?? "";
  if (reportsWritten !== "" && reportsWritten !== "true") {
    throw new InputError("AUDIT_REPORTS is neither true nor empty.");
  }
  const report = await readAuditReport(audit.dir);
  const gitleaks = jobResult(env, "GITLEAKS_RESULT");
  const trufflehog = jobResult(env, "TRUFFLEHOG_RESULT");
  return {
    context,
    audit: {
      result: audit.result,
      report:
        report.state === "missing" && reportsWritten === "true"
          ? { state: "not-downloaded" }
          : report,
    },
    gitleaks: { result: gitleaks, findings },
    trufflehog: { result: trufflehog, verified },
    dependabot,
  };
}

async function readLocations(path: string): Promise<string[]> {
  try {
    const content = await readFile(path, "utf8");
    return content.split("\n").filter((line) => line.trim() !== "");
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }
    throw error;
  }
}

const NOTICES = ["weekly", "verified-secrets", "gate-failure"] as const;
type Notice = (typeof NOTICES)[number];

const WEBHOOK_SECRET: Readonly<Record<Notice, string>> = {
  weekly: "SECURITY_SLACK_WEBHOOK_URL",
  "verified-secrets": "SECURITY_SLACK_WEBHOOK_URL",
  "gate-failure": "SLACK_WEBHOOK_URL",
};

const NOT_CONFIGURED: Readonly<Record<Notice, string>> = {
  weekly:
    "SECURITY_SLACK_WEBHOOK_URL is not set on this repository, so the weekly audit result " +
    "was not posted. Add the secret to enable notifications.",
  "verified-secrets":
    "SECURITY_SLACK_WEBHOOK_URL is not set, so where each verified secret is was not posted. Run " +
    "LOCATIONS_FILE=/dev/stdout .github/scripts/trufflehog-verified.sh in a clone to see it.",
  "gate-failure":
    "SLACK_WEBHOOK_URL is not set on this repository, so the failed CI run on master was not " +
    "posted. Add the ops channel's webhook to enable it.",
};

/** Builds the notice SLACK_NOTICE names and posts it. Returns the exit code. */
export async function main(io: Io): Promise<number> {
  const { env, log } = io;
  try {
    const notice = NOTICES.find((known) => known === env["SLACK_NOTICE"]);
    if (notice === undefined) {
      throw new InputError(`SLACK_NOTICE is not one of ${NOTICES.join(", ")}.`);
    }
    const context = runContext(env);
    let payload: SlackPayload;
    if (notice === "weekly") {
      payload = buildWeeklyPayload(await weeklyRun(env, context));
    } else if (notice === "gate-failure") {
      payload = buildGateFailurePayload(context, jobResult(env, "GATE_RESULT"));
    } else {
      const locations = await readLocations(required(env, "LOCATIONS_FILE"));
      if (locations.length === 0) {
        log("The scan wrote no location of a verified secret, so nothing is posted.");
        return 0;
      }
      payload = buildVerifiedSecretsPayload(context, locations);
    }

    const secret = WEBHOOK_SECRET[notice];
    const rawWebhook = env[secret]?.trim() ?? "";
    if (rawWebhook === "") {
      log(annotation("warning", "Slack not configured", NOT_CONFIGURED[notice]));
      return 0;
    }
    const webhook = parseWebhookUrl(rawWebhook);
    if (webhook === null) {
      log(
        annotation(
          "error",
          "Slack post failed",
          `${secret} is not an https://hooks.slack.com/services/ URL. ` +
            "Set it to the channel's incoming webhook.",
        ),
      );
      return 1;
    }
    await postToSlack(webhook, payload, { fetch: io.fetch, sleep: io.sleep });
    log(`Posted the ${notice} notice to Slack.`);
    return 0;
  } catch (error) {
    if (error instanceof InputError) {
      log(annotation("error", "Slack notice not built", error.message));
      return 2;
    }
    if (error instanceof SlackPostError) {
      log(annotation("error", "Slack post failed", error.message));
      return 1;
    }
    throw error;
  }
}

if (import.meta.main) {
  process.exitCode = await main({
    env: process.env,
    fetch: (url, init) => fetch(url, init),
    sleep: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
    log: (line) => console.log(line),
  });
}
