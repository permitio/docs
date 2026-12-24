// Reads the reports that dependency-audit.sh writes to AUDIT_REPORT_DIR and merges the
// advisories of both scanners, for the merge gate (audit-gate.ts). The Slack message of
// security.yml does not use it: permitio/actions/slack-notify reads the scanners' reports itself.
// Node 24 runs it as is, stripping the types. It needs no package.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

const SEVERITIES = ["CRITICAL", "HIGH", "MODERATE", "LOW", "UNKNOWN"] as const;
type Severity = (typeof SEVERITIES)[number];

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
  | { readonly state: "unreadable"; readonly reason: string }
  | { readonly state: "read"; readonly advisories: readonly Advisory[] };

/** A report this script cannot use; the message says why. */
class InputError extends Error {
  override name = "InputError";
}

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

/** What dependency-audit.sh left in `dir`: nothing when its scan did not complete. */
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
    const advisories = mergeAdvisories(
      await readJson(join(dir, "pnpm-audit.json")),
      await readJson(join(dir, "osv-scanner.json")),
    );
    return { state: "read", advisories };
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
