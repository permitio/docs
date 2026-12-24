/* oxlint-disable max-lines -- one test file for all of the workflows' scripts. */
// Tests for the scripts that the workflows run, and for the config of the workflows' Slack
// messages. The shell scripts run with bash and jq, with stubs for the scanners and gh.
// Run: node --test .github/scripts/*.test.ts

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  compareVersions,
  mergeAdvisories,
  readAuditReport,
  type Advisory as AuditAdvisory,
} from "./audit-report.ts";
import { auditGate, blockingAdvisories } from "./audit-gate.ts";
import { missingNeeds, readJobs } from "./check-ci-needs.ts";

type Env = Readonly<Record<string, string>>;

/** The reports of both scanners for a lockfile with 42 advisories. */
const FIXTURES = fileURLToPath(new URL("testdata/audit/", import.meta.url));

const temporary: string[] = [];
after(async () => {
  await Promise.all(temporary.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "workflow-scripts-"));
  temporary.push(dir);
  return dir;
}

async function auditDir(files: Record<string, unknown>): Promise<string> {
  const dir = await tempDir();
  for (const [name, content] of Object.entries(files)) {
    await writeFile(
      join(dir, name),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
  return dir;
}

const CLEAN_REPORTS = {
  "summary.json": { pnpm: 1862, osv: 1642 },
  "pnpm-audit.json": { advisories: {} },
  "osv-scanner.json": {
    results: [{ packages: [{ package: { name: "react", version: "19.3.0" } }] }],
  },
};

/** A directory of executable bash stubs, by command name, for the front of PATH. */
async function stubs(bodies: Readonly<Record<string, string>>): Promise<string> {
  const dir = await tempDir();
  for (const [name, body] of Object.entries(bodies)) {
    await writeFile(join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  }
  return dir;
}

/** pnpm and osv-scanner stubs that print the fixture reports; osv-scanner read `osv`. */
function scanners(osv: number): Promise<string> {
  return stubs({
    pnpm: `cat '${join(FIXTURES, "pnpm-audit.json")}'\nexit 1`,
    "osv-scanner":
      `cat '${join(FIXTURES, "osv-scanner.json")}'\n` +
      `echo 'Scanned pnpm-lock.yaml file and found ${osv} packages' >&2\nexit 1`,
  });
}

/** The toJSON(needs) of a job that needs these jobs, with these results. */
function needsJson(results: Readonly<Record<string, string>>): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(results).map(([job, result]) => [job, { result }])),
  );
}

function gitIn(cwd: string, ...args: string[]) {
  return promisify(execFile)(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { cwd },
  );
}

/** The fixed version mergeAdvisories gives a pnpm audit advisory found at `version`. */
function pnpmFixedFor(patched: string, version: string): string | null | undefined {
  const report = {
    advisories: {
      "1": {
        module_name: "pkg",
        github_advisory_id: "GHSA-1",
        severity: "high",
        patched_versions: patched,
        findings: [{ version }],
      },
    },
  };
  return mergeAdvisories(report, { results: [] })[0]?.fixed;
}

function gateAdvisory(severity: AuditAdvisory["severity"], fixed: string | null): AuditAdvisory {
  return { package: "pkg", version: "1.0.0", range: null, ids: ["GHSA-x"], severity, fixed };
}

/** A CI workflow with the jobs prek and audit, and a ci-gate job with `gateNeeds`. */
function ciWorkflow(gateNeeds: string, extra = ""): string {
  return (
    "name: CI\non: push\njobs:\n  prek:\n    runs-on: x\n  audit:\n    runs-on: x\n" +
    `  ci-gate:\n    name: CI\n${gateNeeds}    runs-on: x\n${extra}`
  );
}

describe("compareVersions", () => {
  test("compares the numeric parts numerically", () => {
    assert.ok(compareVersions("1.10.0", "1.9.0") > 0);
    assert.ok(compareVersions("1.2", "1.2.1") < 0);
    assert.equal(compareVersions("1.2.0", "1.2"), 0);
  });

  test("orders prereleases as semver does", () => {
    const ordered = [
      "1.0.0-alpha",
      "1.0.0-alpha.1",
      "1.0.0-alpha.beta",
      "1.0.0-beta",
      "1.0.0-beta.2",
      "1.0.0-beta.11",
      "1.0.0-rc.1",
      "1.0.0",
    ];
    for (const [index, version] of ordered.entries()) {
      for (const [other, otherVersion] of ordered.entries()) {
        const order = Math.sign(compareVersions(version, otherVersion));
        assert.equal(order, Math.sign(index - other), `${version} vs ${otherVersion}`);
      }
    }
  });

  test("ignores build metadata", () => {
    assert.equal(compareVersions("1.0.0+build.1", "1.0.0+build.2"), 0);
  });
});

describe("readAuditReport", () => {
  test("no summary.json: the audit did not complete", async () => {
    assert.deepEqual(await readAuditReport(await tempDir()), { state: "missing" });
  });

  for (const summary of [
    { pnpm: 1862, osv: 0 },
    { pnpm: 0, osv: 1642 },
    { pnpm: 1.5, osv: 1642 },
    { pnpm: "many" },
    { npm: 1862, osv: 1642 },
  ]) {
    test(`a summary with no package counts above 0: ${JSON.stringify(summary)}`, async () => {
      const dir = await auditDir({ ...CLEAN_REPORTS, "summary.json": summary });
      assert.deepEqual(await readAuditReport(dir), {
        state: "unreadable",
        reason: "summary.json has no pnpm and osv package counts above 0",
      });
    });
  }

  test("a report that is not JSON", async () => {
    const dir = await auditDir({ ...CLEAN_REPORTS, "osv-scanner.json": "not json" });
    assert.deepEqual(await readAuditReport(dir), {
      state: "unreadable",
      reason: "a report is not JSON",
    });
  });

  test("a report file that is missing", async () => {
    const dir = await auditDir({ "summary.json": { pnpm: 1, osv: 1 } });
    assert.deepEqual(await readAuditReport(dir), {
      state: "unreadable",
      reason: "a report file is missing",
    });
  });

  test("the reports of 7d950161's lockfile: 42 advisories, as Dependabot counted", async () => {
    const report = await readAuditReport(FIXTURES);
    assert.equal(report.state, "read");
    assert.equal(report.advisories.length, 42);
    const severe = report.advisories.filter(
      (a) => a.severity === "CRITICAL" || a.severity === "HIGH",
    );
    assert.equal(severe.filter((a) => a.severity === "CRITICAL").length, 4);
    assert.equal(severe.length, 22);
  });

  test("a pnpm audit advisory osv-scanner did not report is kept, once", async () => {
    const advisory = {
      module_name: "lib",
      github_advisory_id: "GHSA-aaaa",
      severity: "moderate",
      vulnerable_versions: "<1.4.2",
      findings: [{ version: "1.4.0" }, { version: "1.4.0" }],
    };
    const dir = await auditDir({
      ...CLEAN_REPORTS,
      "pnpm-audit.json": { advisories: { "1": advisory, "2": advisory } },
    });
    const report = await readAuditReport(dir);
    assert.equal(report.state, "read");
    assert.deepEqual(report.advisories, [
      {
        package: "lib",
        version: "1.4.0",
        range: "<1.4.2",
        ids: ["GHSA-aaaa"],
        severity: "MODERATE",
        fixed: null,
      },
    ]);
  });

  test("a pnpm audit advisory found at several versions gives its range only", async () => {
    const dir = await auditDir({
      ...CLEAN_REPORTS,
      "pnpm-audit.json": {
        advisories: {
          "1": {
            module_name: "lib",
            github_advisory_id: "GHSA-bbbb",
            severity: "bogus",
            vulnerable_versions: "<2.0.0",
            findings: [{ version: "1.0.0" }, { version: "1.1.0" }],
          },
          "2": { module_name: "lib", severity: "high", findings: [{ version: "1.0.0" }] },
          "3": { github_advisory_id: "GHSA-cccc", severity: "high" },
          "4": "not an advisory",
        },
      },
    });
    const report = await readAuditReport(dir);
    assert.equal(report.state, "read");
    assert.deepEqual(report.advisories, [
      {
        package: "lib",
        version: null,
        range: "<2.0.0",
        ids: ["GHSA-bbbb"],
        severity: "UNKNOWN",
        fixed: null,
      },
    ]);
  });

  test("a pnpm audit report that is not an object", async () => {
    const dir = await auditDir({ ...CLEAN_REPORTS, "pnpm-audit.json": [] });
    assert.deepEqual(await readAuditReport(dir), {
      state: "unreadable",
      reason: "pnpm-audit.json is not a JSON object",
    });
  });

  test("a prerelease fix above a prerelease install is kept", async () => {
    const dir = await auditDir({
      ...CLEAN_REPORTS,
      "osv-scanner.json": {
        results: [
          {
            packages: [
              {
                package: { name: "pkg", version: "2.0.0-rc.1" },
                groups: [{ ids: ["GHSA-1"], max_severity: "7.5" }],
                vulnerabilities: [
                  {
                    id: "GHSA-1",
                    affected: [
                      {
                        package: { name: "pkg" },
                        ranges: [
                          {
                            events: [
                              { introduced: "0" },
                              { fixed: "1.9.9" },
                              { introduced: "2.0.0-rc.0" },
                              { fixed: "2.0.0-rc.3" },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const report = await readAuditReport(dir);
    assert.equal(report.state, "read");
    assert.equal(report.advisories[0]?.fixed, "2.0.0-rc.3");
  });

  test("osv-scanner's CVSS score when an advisory has no GitHub severity", async () => {
    const dir = await auditDir({
      ...CLEAN_REPORTS,
      "osv-scanner.json": {
        results: [
          {
            packages: [
              {
                package: { name: "pkg", version: "1.0.0" },
                groups: [{ ids: ["OSV-1"], max_severity: "9.8" }],
                vulnerabilities: [
                  {
                    id: "OSV-1",
                    affected: [
                      {
                        package: { name: "pkg" },
                        ranges: [{ events: [{ introduced: "0" }, { fixed: "1.0.5" }] }],
                      },
                      {
                        package: { name: "pkg" },
                        ranges: [{ events: [{ introduced: "2.0.0" }, { fixed: "2.0.1" }] }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const report = await readAuditReport(dir);
    assert.equal(report.state, "read");
    assert.equal(report.advisories[0]?.severity, "CRITICAL");
    assert.equal(report.advisories[0]?.fixed, "1.0.5");
  });
});

describe("the workflow scripts' outputs", { timeout: 10_000 }, () => {
  const SCRIPTS = fileURLToPath(new URL("./", import.meta.url));

  /**
   * Runs a script of .github/scripts with bash in a new directory holding `files`; its exit
   * code, stdout and step outputs.
   */
  async function runScript(
    script: string,
    stubDir: string,
    env: Env = {},
    files: Readonly<Record<string, string>> = {},
  ) {
    const work = await tempDir();
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(work, name), content);
    }
    const output = join(await tempDir(), "github-output");
    await writeFile(output, "");
    let code = 0;
    let stdout = "";
    try {
      ({ stdout } = await promisify(execFile)("bash", [join(SCRIPTS, script)], {
        cwd: work,
        env: { PATH: `${stubDir}:${process.env["PATH"] ?? ""}`, GITHUB_OUTPUT: output, ...env },
      }));
    } catch (error) {
      const failed = error as { code?: unknown; stdout?: unknown };
      code = typeof failed.code === "number" ? failed.code : -1;
      stdout = String(failed.stdout ?? "");
    }
    return { code, stdout, outputs: await readFile(output, "utf8"), work };
  }

  /** Runs gitleaks-history.sh in a repository with `commits` commits, and a gitleaks stub with 2 findings. */
  async function history(commits: number, config = true) {
    const repo = await tempDir();
    await gitIn(repo, "init", "-q");
    if (config) {
      await writeFile(join(repo, ".gitleaks.toml"), "");
    }
    for (let n = 0; n < commits; n += 1) {
      await gitIn(repo, "commit", "-q", "--allow-empty", "-m", `c${n}`);
    }
    const sarif = JSON.stringify({ runs: [{ results: [{}, {}] }] });
    const gitleaks = await stubs({
      gitleaks:
        "while [[ $# -gt 0 ]]; do [[ $1 == --report-path ]] && out=$2; shift; done\n" +
        `echo '${sarif}' > "$out"`,
    });
    const output = join(await tempDir(), "github-output");
    await writeFile(output, "");
    let code = 0;
    try {
      await promisify(execFile)("bash", [join(SCRIPTS, "gitleaks-history.sh")], {
        cwd: repo,
        env: {
          PATH: `${gitleaks}:${process.env["PATH"] ?? ""}`,
          GITHUB_OUTPUT: output,
          RUNNER_TEMP: await tempDir(),
        },
      });
    } catch (error) {
      const failed = error as { code?: unknown };
      code = typeof failed.code === "number" ? failed.code : -1;
    }
    return { code, outputs: await readFile(output, "utf8") };
  }

  describe("dependency-audit.sh", () => {
    const LOCKFILE = { "pnpm-lock.yaml": "" };

    test("the reports it keeps are the ones readAuditReport reads", async () => {
      const reports = join(await tempDir(), "audit");
      const run = await runScript(
        "dependency-audit.sh",
        await scanners(1642),
        { AUDIT_REPORT_DIR: reports },
        LOCKFILE,
      );
      assert.equal(run.code, 1, "findings fail the audit");
      const report = await readAuditReport(reports);
      assert.equal(report.state, "read");
      assert.equal(report.advisories.length, 42);
      const summary: unknown = JSON.parse(await readFile(join(reports, "summary.json"), "utf8"));
      assert.deepEqual(summary, { pnpm: 1647, osv: 1642 });
    });

    test("no finding: the report it keeps lists the packages osv-scanner read", async () => {
      const clean = JSON.stringify(CLEAN_REPORTS["osv-scanner.json"]);
      const stubDir = await stubs({
        pnpm: `echo '{"advisories":{},"metadata":{"totalDependencies":1862}}'`,
        // Without --all-packages, osv-scanner leaves them out.
        "osv-scanner":
          `[[ " $* " == *" --all-packages "* ]] && echo '${clean}' || echo '{"results":[]}'\n` +
          "echo 'Scanned pnpm-lock.yaml file and found 1642 packages' >&2",
      });
      const reports = join(await tempDir(), "audit");
      const run = await runScript(
        "dependency-audit.sh",
        stubDir,
        { AUDIT_REPORT_DIR: reports },
        LOCKFILE,
      );
      assert.equal(run.code, 0);
      assert.equal(await readFile(join(reports, "osv-scanner.json"), "utf8"), `${clean}\n`);
      assert.deepEqual(await readAuditReport(reports), { state: "read", advisories: [] });
    });

    test("a package with a finding among ones without: one annotation", async () => {
      const report = {
        results: [
          {
            packages: [
              { package: { name: "clean", version: "1.0.0" } },
              {
                package: { name: "bad", version: "1.0.0" },
                groups: [{ ids: ["GHSA-1"], max_severity: "7.5" }],
              },
            ],
          },
        ],
      };
      const stubDir = await stubs({
        pnpm: `echo '{"advisories":{},"metadata":{"totalDependencies":2}}'`,
        "osv-scanner": `echo '${JSON.stringify(report)}'\necho 'found 2 packages' >&2\nexit 1`,
      });
      const run = await runScript("dependency-audit.sh", stubDir, {}, LOCKFILE);
      assert.equal(run.code, 1);
      assert.deepEqual(run.stdout.match(/^::error .*$/gm), [
        "::error title=osv-scanner::bad 1.0.0: GHSA-1 (CVSS 7.5)",
      ]);
    });

    test("a scanner that read no package: no reports", async () => {
      const reports = join(await tempDir(), "audit");
      const run = await runScript(
        "dependency-audit.sh",
        await scanners(0),
        { AUDIT_REPORT_DIR: reports },
        LOCKFILE,
      );
      assert.equal(run.code, 2);
      assert.deepEqual(await readAuditReport(reports), { state: "missing" });
    });

    test("pnpm audit that returned an error: exit 2, with its message", async () => {
      const error = {
        error: { code: "ERR_PNPM_AUDIT_BAD_RESPONSE", message: "The audit endpoint failed" },
      };
      const stubDir = await stubs({
        pnpm: `printf '%s\\n' '${JSON.stringify(error)}'\nexit 1`,
        "osv-scanner": "exit 99",
      });
      const reports = join(await tempDir(), "audit");
      const run = await runScript(
        "dependency-audit.sh",
        stubDir,
        { AUDIT_REPORT_DIR: reports },
        LOCKFILE,
      );
      assert.equal(run.code, 2);
      assert.match(run.stdout, /pnpm audit returned no report: The audit endpoint failed/);
      assert.deepEqual(await readAuditReport(reports), { state: "missing" });
    });

    test("pnpm audit findings alone fail the audit, one annotation each", async () => {
      const stubDir = await stubs({
        pnpm: `cat '${join(FIXTURES, "pnpm-audit.json")}'\nexit 1`,
        "osv-scanner":
          `printf '%s\\n' '{"results": []}'\n` +
          "echo 'Scanned pnpm-lock.yaml file and found 1647 packages' >&2",
      });
      const run = await runScript("dependency-audit.sh", stubDir, {}, LOCKFILE);
      assert.equal(run.code, 1);
      assert.match(run.stdout, /^pnpm audit: 42 advisory\(ies\) in 1647 package\(s\) read\.$/m);
      assert.equal(run.stdout.match(/^::error title=pnpm audit /gm)?.length, 42);
      const joi = run.stdout.split("\n").find((line) => line.includes("::joi "));
      assert.match(
        joi ?? "",
        /^::error title=pnpm audit high::joi 17\.13\.8: GHSA-4528-x5fx-h6hg /,
      );
      assert.match(joi ?? "", /\. Fixed in >=17\.13\.9\.$/);
    });

    test("pnpm audit that read no package: exit 2", async () => {
      const report = { advisories: {}, metadata: { totalDependencies: 0 } };
      const stubDir = await stubs({
        pnpm: `printf '%s\\n' '${JSON.stringify(report)}'`,
        "osv-scanner": "exit 99",
      });
      const run = await runScript("dependency-audit.sh", stubDir, {}, LOCKFILE);
      assert.equal(run.code, 2);
      assert.match(run.stdout, /pnpm audit read no package from pnpm-lock\.yaml/);
    });

    test("no pnpm-lock.yaml: exit 2 before any scanner runs", async () => {
      const stubDir = await stubs({ pnpm: "exit 99", "osv-scanner": "exit 99" });
      const run = await runScript("dependency-audit.sh", stubDir);
      assert.equal(run.code, 2);
      assert.match(run.stdout, /pnpm-lock\.yaml is missing from the repository root/);
    });
  });

  describe("trufflehog-verified.sh", () => {
    const FINISHED = JSON.stringify({
      level: "info",
      msg: "finished scanning",
      chunks: 1,
      bytes: 2,
    });
    const RESULT = JSON.stringify({
      DetectorName: "AWS",
      Redacted: "AKIA****",
      SourceMetadata: { Data: { Git: { file: "a.mdx", line: 3, commit: "0123456789abcdef" } } },
    });

    /** A trufflehog that prints `results` and the finished line, then exits `status`. */
    function trufflehog(results: string, status: number): Promise<string> {
      return stubs({
        trufflehog: `printf '%s\\n' '${results}'\nprintf '%s\\n' '${FINISHED}' >&2\nexit ${status}`,
      });
    }

    test("a verified secret: verified=1, and its location", async () => {
      const locations = join(await tempDir(), "locations.txt");
      const run = await runScript("trufflehog-verified.sh", await trufflehog(RESULT, 183), {
        LOCATIONS_FILE: locations,
      });
      assert.equal(run.code, 1);
      assert.equal(run.outputs, "verified=1\n");
      assert.equal(
        await readFile(locations, "utf8"),
        "• AWS (AKIA****): a.mdx, line 3, commit 0123456789ab\n",
      );
    });

    test("no verified secret: verified=0", async () => {
      const run = await runScript("trufflehog-verified.sh", await trufflehog("", 0), {
        LOCATIONS_FILE: join(await tempDir(), "locations.txt"),
      });
      assert.equal(run.code, 0);
      assert.equal(run.outputs, "verified=0\n");
    });

    test("results that are not JSON lines: exit 2 and no count", async () => {
      const run = await runScript("trufflehog-verified.sh", await trufflehog("{not json", 0), {
        LOCATIONS_FILE: join(await tempDir(), "locations.txt"),
      });
      assert.equal(run.code, 2);
      assert.equal(run.outputs, "");
    });

    type Commits = Readonly<{ first: string; last: string }>;

    /**
     * Runs the script in a repository of three commits, with a trufflehog stub that writes
     * its arguments to `args` ("" when it never ran). `env` gets the first and last commit ids.
     */
    async function inRepo(env: (ids: Commits) => Env) {
      const repo = await tempDir();
      await gitIn(repo, "init", "-q");
      const commits: string[] = [];
      for (const n of [1, 2, 3]) {
        await gitIn(repo, "commit", "-q", "--allow-empty", "-m", `c${n}`);
        const head = await gitIn(repo, "rev-parse", "HEAD");
        commits.push(head.stdout.trim());
      }
      const argsFile = join(await tempDir(), "args");
      const stub = await stubs({
        trufflehog: `printf '%s\\n' "$@" > '${argsFile}'\nprintf '%s\\n' '${FINISHED}' >&2`,
      });
      const ids = { first: commits[0] ?? "", last: commits[2] ?? "" };
      let code = 0;
      let stdout = "";
      try {
        ({ stdout } = await promisify(execFile)("bash", [join(SCRIPTS, "trufflehog-verified.sh")], {
          cwd: repo,
          env: {
            PATH: `${stub}:${process.env["PATH"] ?? ""}`,
            LOCATIONS_FILE: join(await tempDir(), "locations.txt"),
            ...env(ids),
          },
        }));
      } catch (error) {
        const failed = error as { code?: unknown; stdout?: unknown };
        code = typeof failed.code === "number" ? failed.code : -1;
        stdout = String(failed.stdout ?? "");
      }
      const args = await readFile(argsFile, "utf8").catch(() => "");
      return { code, stdout, args, ids };
    }

    test("a pull request's range: only the commits after SINCE_COMMIT up to HEAD_COMMIT", async () => {
      const run = await inRepo(({ first, last }) => ({ SINCE_COMMIT: first, HEAD_COMMIT: last }));
      const { first, last } = run.ids;
      assert.equal(run.code, 0);
      assert.match(run.stdout, /^Scanning 2 commit\(s\): /m);
      assert.match(run.args, new RegExp(`^--since-commit=${first}$`, "m"));
      assert.match(run.args, new RegExp(`^--branch=${last}$`, "m"));
    });

    test("SINCE_COMMIT all zeros: every commit HEAD_COMMIT reaches", async () => {
      const run = await inRepo(({ last }) => ({ SINCE_COMMIT: "0".repeat(40), HEAD_COMMIT: last }));
      assert.equal(run.code, 0);
      assert.match(run.stdout, /^Scanning 3 commit\(s\): /m);
      assert.doesNotMatch(run.args, /--since-commit/);
      assert.match(run.args, /^--branch=/m);
    });

    test("no HEAD_COMMIT: the whole history, with no range flags", async () => {
      const run = await inRepo(() => ({}));
      assert.equal(run.code, 0);
      assert.match(run.args, /^git$/m);
      assert.doesNotMatch(run.args, /--since-commit|--branch/);
    });

    for (const [name, env, message] of [
      [
        "a range that holds no commit",
        ({ last }: Commits) => ({ SINCE_COMMIT: last, HEAD_COMMIT: last }),
        /holds no commit/,
      ],
      [
        "a commit the clone does not have",
        ({ last }: Commits) => ({
          SINCE_COMMIT: "f".repeat(40),
          HEAD_COMMIT: last,
        }),
        /git cannot read the range/,
      ],
      [
        "a SINCE_COMMIT that is not a commit id",
        ({ last }: Commits) => ({ SINCE_COMMIT: "HEAD~1", HEAD_COMMIT: last }),
        /SINCE_COMMIT is 'HEAD~1', not a commit id/,
      ],
      [
        "SINCE_COMMIT without HEAD_COMMIT",
        ({ first }: Commits) => ({ SINCE_COMMIT: first }),
        /without HEAD_COMMIT/,
      ],
    ] as const) {
      test(`${name}: exit 2, and TruffleHog never runs`, async () => {
        const run = await inRepo(env);
        assert.equal(run.code, 2);
        assert.match(run.stdout, message);
        assert.equal(run.args, "");
      });
    }
  });

  describe("dependency-gate.sh", () => {
    const LOCKFILE = { "pnpm-lock.yaml": "" };

    test("findings: each one a warning, and the fixable HIGH ones fail the job", async () => {
      const reports = await tempDir();
      const run = await runScript(
        "dependency-gate.sh",
        await scanners(1642),
        { AUDIT_REPORT_DIR: reports },
        LOCKFILE,
      );
      assert.equal(run.code, 1);
      assert.match(run.stdout, /^::warning title=pnpm audit /m);
      assert.match(run.stdout, /^::warning title=osv-scanner::/m);
      assert.doesNotMatch(run.stdout, /^::error title=(pnpm audit|osv-scanner)/m);
      assert.match(run.stdout, /^::error title=Dependency audit::\S+ .*\((HIGH|CRITICAL)\)/m);
      assert.match(run.stdout, /fixable HIGH or CRITICAL advisory\(ies\) block the merge/);
      assert.match(run.stdout, /^To fix: pnpm audit --fix=update\./m);
    });

    test("no finding: it passes without running the gate", async () => {
      const clean = await stubs({
        pnpm: `echo '{"advisories":{},"metadata":{"totalDependencies":12}}'`,
        "osv-scanner":
          `echo '{"results":[]}'\n` +
          `echo 'Scanned pnpm-lock.yaml file and found 12 packages' >&2`,
      });
      const run = await runScript(
        "dependency-gate.sh",
        clean,
        { AUDIT_REPORT_DIR: await tempDir() },
        LOCKFILE,
      );
      assert.equal(run.code, 0);
      assert.doesNotMatch(run.stdout, /block the merge|To fix:/);
    });

    test("an audit that did not complete stays a failure, exit 2", async () => {
      const run = await runScript(
        "dependency-gate.sh",
        await scanners(0),
        { AUDIT_REPORT_DIR: await tempDir() },
        LOCKFILE,
      );
      assert.equal(run.code, 2);
    });

    test("no AUDIT_REPORT_DIR: it stops before scanning", async () => {
      const run = await runScript("dependency-gate.sh", await scanners(1642), {}, LOCKFILE);
      assert.notEqual(run.code, 0);
      assert.doesNotMatch(run.stdout, /pnpm audit:/);
    });
  });

  describe("dependency-audit.sh annotations", () => {
    test("scanner text cannot end the annotation or start another command", async () => {
      const report = {
        advisories: {
          "1": {
            module_name: "evil",
            severity: "high",
            github_advisory_id: "GHSA-1",
            title: "50% off\n::error::forged",
            patched_versions: ">=2.0.0",
            findings: [{ version: "1.0.0" }],
          },
        },
        metadata: { totalDependencies: 3 },
      };
      const scanner = await stubs({
        pnpm: `echo '${JSON.stringify(report)}'\nexit 1`,
        "osv-scanner": `echo '{"results":[]}'\necho 'found 3 packages' >&2`,
      });
      const run = await runScript("dependency-audit.sh", scanner, {}, { "pnpm-lock.yaml": "" });
      assert.equal(run.code, 1);
      assert.match(run.stdout, /50%25 off%0A::error::forged/);
      assert.doesNotMatch(run.stdout, /^::error::forged/m);
    });

    test("AUDIT_ANNOTATION must be error or warning", async () => {
      const run = await runScript(
        "dependency-audit.sh",
        await scanners(1642),
        { AUDIT_ANNOTATION: "notice" },
        { "pnpm-lock.yaml": "" },
      );
      assert.equal(run.code, 2);
    });
  });

  describe("dependabot-queue.sh", () => {
    const ENV = { GITHUB_REPOSITORY: "permitio/docs" };

    test("counts the open pull requests and the oldest one's age in days", async () => {
      const day = 86_400_000;
      const prs = [
        { createdAt: new Date(Date.now() - 9.5 * day).toISOString().replace(/\.\d+Z$/, "Z") },
        { createdAt: new Date(Date.now() - 2 * day).toISOString().replace(/\.\d+Z$/, "Z") },
      ];
      const gh = await stubs({ gh: `echo '${JSON.stringify(prs)}'` });
      const run = await runScript("dependabot-queue.sh", gh, ENV);
      assert.equal(run.code, 0);
      assert.equal(run.outputs, "open=2\noldest_days=9\n");
    });

    test("none open: 0, and no age", async () => {
      const run = await runScript("dependabot-queue.sh", await stubs({ gh: "echo '[]'" }), ENV);
      assert.equal(run.code, 0);
      assert.equal(run.outputs, "open=0\noldest_days=\n");
    });

    test("the API call fails: a warning, exit 1, no counts", async () => {
      const run = await runScript("dependabot-queue.sh", await stubs({ gh: "exit 1" }), ENV);
      assert.equal(run.code, 1);
      assert.match(run.stdout, /^::warning title=Dependabot queue not counted::/m);
      assert.equal(run.outputs, "");
    });
  });

  describe("ci-result.sh", () => {
    test("every job succeeded: it passes", async () => {
      const run = await runScript("ci-result.sh", "", {
        NEEDS_JSON: needsJson({ prek: "success", audit: "success" }),
      });
      assert.equal(run.code, 0);
      assert.match(run.stdout, /Every job succeeded/);
    });

    for (const result of ["failure", "cancelled", "skipped"]) {
      test(`a ${result} job fails it, and is named`, async () => {
        const run = await runScript("ci-result.sh", "", {
          NEEDS_JSON: needsJson({ prek: "success", audit: result }),
        });
        assert.equal(run.code, 1);
        assert.ok(run.stdout.includes(`Jobs that did not succeed: audit (${result})`));
      });
    }

    test("a job in ALLOW_SKIPPED may be skipped; failing still fails", async () => {
      const skipped = await runScript("ci-result.sh", "", {
        NEEDS_JSON: needsJson({ prek: "success", "dependency-review": "skipped" }),
        ALLOW_SKIPPED: "dependency-review",
      });
      assert.equal(skipped.code, 0);
      const failed = await runScript("ci-result.sh", "", {
        NEEDS_JSON: needsJson({ prek: "success", "dependency-review": "failure" }),
        ALLOW_SKIPPED: "dependency-review",
      });
      assert.equal(failed.code, 1);
    });

    test("ALLOW_SKIPPED matches whole job names only", async () => {
      const run = await runScript("ci-result.sh", "", {
        NEEDS_JSON: needsJson({ review: "skipped" }),
        ALLOW_SKIPPED: "dependency-review",
      });
      assert.equal(run.code, 1);
    });

    test("no job, or results that are not JSON: exit 2", async () => {
      const none = await runScript("ci-result.sh", "", { NEEDS_JSON: "{}" });
      assert.equal(none.code, 2);
      const unreadable = await runScript("ci-result.sh", "", { NEEDS_JSON: "not json" });
      assert.equal(unreadable.code, 2);
    });
  });

  describe("gitleaks-history.sh", () => {
    test("counts the findings into the step output, and passes", async () => {
      const run = await history(2);
      assert.equal(run.code, 0);
      assert.equal(run.outputs, "findings=2\n");
    });

    test("a clone without the history: exit 2, no count", async () => {
      const run = await history(1);
      assert.equal(run.code, 2);
      assert.equal(run.outputs, "");
    });

    test("no .gitleaks.toml: exit 2", async () => {
      const run = await history(2, false);
      assert.equal(run.code, 2);
    });
  });
});

describe("mergeAdvisories: pnpm audit's fixed version", () => {
  test("the >= bound of patched_versions", () => {
    assert.equal(pnpmFixedFor(">=1.2.3", "1.0.0"), "1.2.3");
  });

  test("the lowest bound above the installed version, of several", () => {
    assert.equal(pnpmFixedFor(">=1.2.3 <2.0.0 || >=2.1.0", "2.0.5"), "2.1.0");
    assert.equal(pnpmFixedFor(">=2.1.0 || >=1.2.3 <2.0.0", "1.0.0"), "1.2.3");
  });

  test("no fix yet, or none above the installed version: null", () => {
    assert.equal(pnpmFixedFor("<0.0.0", "1.0.0"), null);
    assert.equal(pnpmFixedFor(">=1.0.0", "1.0.0"), null);
  });
});

describe("audit-gate.ts", () => {
  test("only HIGH and CRITICAL advisories with a fixed version block", () => {
    const all = [
      gateAdvisory("CRITICAL", "2.0.0"),
      gateAdvisory("HIGH", "1.0.1"),
      gateAdvisory("HIGH", null),
      gateAdvisory("MODERATE", "1.0.1"),
      gateAdvisory("LOW", "1.0.1"),
      gateAdvisory("UNKNOWN", "1.0.1"),
    ];
    assert.deepEqual(blockingAdvisories(all), all.slice(0, 2));
  });

  test("the fixture's fixable HIGH and CRITICAL advisories fail it, one error each", async () => {
    const logs: string[] = [];
    const code = await auditGate(FIXTURES, (line) => {
      logs.push(line);
    });
    assert.equal(code, 1);
    const report = await readAuditReport(FIXTURES);
    assert.equal(report.state, "read");
    const expected = report.state === "read" ? blockingAdvisories(report.advisories).length : -1;
    assert.ok(expected > 0);
    const errors = logs.filter((line) => line.startsWith("::error title=Dependency audit::"));
    assert.equal(errors.length, expected);
  });

  test("an advisory's text is encoded, so it cannot end the annotation", async () => {
    const dir = await tempDir();
    const pnpmReport = {
      advisories: {
        "1": {
          module_name: "50%-off\n::error::forged",
          severity: "high",
          github_advisory_id: "GHSA-1",
          vulnerable_versions: "<2.0.0",
          patched_versions: ">=2.0.0",
          findings: [{ version: "1.0.0" }],
        },
      },
      metadata: { totalDependencies: 3 },
    };
    await writeFile(join(dir, "pnpm-audit.json"), JSON.stringify(pnpmReport));
    await writeFile(join(dir, "osv-scanner.json"), JSON.stringify({ results: [] }));
    await writeFile(join(dir, "summary.json"), JSON.stringify({ pnpm: 3, osv: 3 }));
    const logs: string[] = [];
    const code = await auditGate(dir, (line) => {
      logs.push(line);
    });
    assert.equal(code, 1);
    assert.match(logs[0] ?? "", /^::error title=Dependency audit::50%25-off%0A::error::forged /);
  });

  test("reports it cannot read: exit 2", async () => {
    const logs: string[] = [];
    const code = await auditGate(await tempDir(), (line) => {
      logs.push(line);
    });
    assert.equal(code, 2);
    assert.match(logs[0] ?? "", /^::error title=Dependency audit::Could not read the audit/);
  });
});

describe("check-ci-needs.ts", () => {
  test("a block list or an inline list that names every job: nothing missing", () => {
    assert.deepEqual(missingNeeds(ciWorkflow("    needs:\n      - prek\n      - audit\n")), []);
    assert.deepEqual(missingNeeds(ciWorkflow("    needs: [prek, audit]\n")), []);
  });

  test("a job left out of needs is reported", () => {
    assert.deepEqual(missingNeeds(ciWorkflow("    needs: [prek]\n")), ["audit"]);
    assert.deepEqual(missingNeeds(ciWorkflow("    needs: prek\n")), ["audit"]);
  });

  test("a job that runs after the gate is not one it must need", () => {
    const notify = "  notify:\n    needs: [ci-gate]\n    runs-on: x\n";
    assert.deepEqual(missingNeeds(ciWorkflow("    needs: [prek, audit]\n", notify)), []);
  });

  test("a workflow without the gate job is an error", () => {
    assert.throws(() => missingNeeds("jobs:\n  prek:\n    runs-on: x\n"), /no ci-gate job/);
  });

  test("ci.yml itself: the gate needs every job", async () => {
    const ci = fileURLToPath(new URL("../workflows/ci.yml", import.meta.url));
    assert.deepEqual(missingNeeds(await readFile(ci, "utf8")), []);
  });
});

interface SlackStep {
  readonly job: string;
  /** The ids of the job's steps up to this one. */
  readonly steps: readonly string[];
  readonly config: string;
}

/** The steps of a workflow that have a `config: |` block, as permitio/actions/slack-notify takes. */
function slackSteps(workflow: string): SlackStep[] {
  const found: SlackStep[] = [];
  let job = "";
  let steps: string[] = [];
  const lines = workflow.split("\n");
  for (const [index, line] of lines.entries()) {
    const nextJob = /^ {2}([\w-]+):$/.exec(line)?.[1];
    if (nextJob !== undefined) {
      job = nextJob;
      steps = [];
    }
    const id = /^ {8}id: ([\w-]+)$/.exec(line)?.[1];
    if (id !== undefined) {
      steps.push(id);
    }
    const indent = /^( +)config: \|$/.exec(line)?.[1];
    if (indent !== undefined) {
      const rest = lines.slice(index + 1);
      const end = rest.findIndex((next) => next !== "" && !next.startsWith(`${indent} `));
      const config = rest.slice(0, end === -1 ? rest.length : end).join("\n");
      found.push({ job, steps: [...steps], config });
    }
  }
  return found;
}

function namesIn(config: string, pattern: RegExp): string[] {
  return [...config.matchAll(pattern)].flatMap((match) => match.slice(1).filter(Boolean));
}

describe("the workflows' Slack messages", () => {
  const WORKFLOWS = fileURLToPath(new URL("../workflows/", import.meta.url));

  test("each config is JSON, and names only jobs and steps that its step can read", async () => {
    let messages = 0;
    for (const file of await readdir(WORKFLOWS)) {
      const workflow = await readFile(join(WORKFLOWS, file), "utf8");
      const found = slackSteps(workflow);
      const uses = workflow.match(/uses: permitio\/actions\/slack-notify@/g)?.length ?? 0;
      assert.equal(found.length, uses, `${file}: one config for each message`);
      messages += uses;
      const { needs } = readJobs(workflow);
      for (const { job, steps, config } of found) {
        assert.doesNotThrow(() => JSON.parse(config), `${file}, ${job}: config is not JSON`);
        for (const name of namesIn(config, /"job": "([^"]+)"|\{needs\.([\w-]+)/g)) {
          assert.ok(needs.get(job)?.includes(name), `${file}: ${job} does not need ${name}`);
        }
        for (const name of namesIn(config, /"step": "([^"]+)"|\{steps\.([\w-]+)/g)) {
          assert.ok(steps.includes(name), `${file}: ${job} has no step ${name} before the message`);
        }
      }
    }
    assert.ok(messages > 0);
  });

  test("no message is left on dry-run, which posts nothing", async () => {
    for (const file of await readdir(WORKFLOWS)) {
      assert.doesNotMatch(await readFile(join(WORKFLOWS, file), "utf8"), /dry-run: *["']?true/);
    }
  });
});

/** Runs a shell script with arguments; its exit code and stdout. */
async function runWithArgs(
  script: string,
  args: readonly string[],
  env: Env = {},
): Promise<{ code: number; stdout: string }> {
  try {
    const { stdout } = await promisify(execFile)("bash", [script, ...args], {
      env: { PATH: process.env["PATH"] ?? "", ...env },
    });
    return { code: 0, stdout };
  } catch (error) {
    const failed = error as { code?: unknown; stdout?: unknown };
    return {
      code: typeof failed.code === "number" ? failed.code : -1,
      stdout: String(failed.stdout ?? ""),
    };
  }
}

async function sha256(path: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

describe("install-release-binary.sh", { timeout: 20_000 }, () => {
  const INSTALL = fileURLToPath(new URL("install-release-binary.sh", import.meta.url));
  const BINARY = "#!/bin/sh\necho tool 1.0\n";

  /** A release asset: the binary alone, or inside tool-1.0/ in a .tar.gz or .tar.xz. */
  async function asset(kind: "raw" | "tar.gz" | "tar.xz"): Promise<string> {
    const dir = await tempDir();
    if (kind === "raw") {
      await writeFile(join(dir, "tool"), BINARY);
      return join(dir, "tool");
    }
    await mkdir(join(dir, "tool-1.0"));
    await writeFile(join(dir, "tool-1.0", "tool"), BINARY);
    const archive = join(dir, `tool.${kind}`);
    const flag = kind === "tar.gz" ? "-czf" : "-cJf";
    await promisify(execFile)("tar", [flag, archive, "-C", dir, "tool-1.0"]);
    return archive;
  }

  for (const kind of ["raw", "tar.gz", "tar.xz"] as const) {
    test(`a ${kind} asset with the pinned SHA-256: installs the binary, executable`, async () => {
      const path = await asset(kind);
      const binDir = join(await tempDir(), "bin");
      const inside = kind === "raw" ? "tool" : "tool-1.0/tool";
      const run = await runWithArgs(INSTALL, [
        `file://${path}`,
        await sha256(path),
        inside,
        binDir,
      ]);
      assert.equal(run.code, 0);
      assert.equal(await readFile(join(binDir, "tool"), "utf8"), BINARY);
      const installed = await stat(join(binDir, "tool"));
      assert.equal(installed.mode & 0o777, 0o755);
    });
  }

  test("a SHA-256 that does not match: exit 1, and no binary", async () => {
    const path = await asset("tar.xz");
    const binDir = join(await tempDir(), "bin");
    const run = await runWithArgs(INSTALL, [
      `file://${path}`,
      "a".repeat(64),
      "tool-1.0/tool",
      binDir,
    ]);
    assert.equal(run.code, 1);
    assert.match(run.stdout, /^::error title=Checksum mismatch::/m);
    const installed = await readdir(binDir).catch(() => []);
    assert.deepEqual(installed, []);
  });

  test("an archive without the binary: exit 1", async () => {
    const path = await asset("tar.gz");
    const run = await runWithArgs(INSTALL, [
      `file://${path}`,
      await sha256(path),
      "tool-1.0/other",
      join(await tempDir(), "bin"),
    ]);
    assert.equal(run.code, 1);
    assert.match(run.stdout, /holds no tool-1\.0\/other/);
  });

  test("a download that fails: exit 1", async () => {
    const missing = join(await tempDir(), "missing.tar.gz");
    const run = await runWithArgs(INSTALL, [
      `file://${missing}`,
      "a".repeat(64),
      "x",
      await tempDir(),
    ]);
    assert.equal(run.code, 1);
    assert.match(run.stdout, /Could not download/);
  });

  test("wrong arguments: exit 2", async () => {
    const dir = await tempDir();
    const sha = "a".repeat(64);
    for (const args of [
      ["file:///x", sha, "x"],
      ["file:///x", "ABC", "x", dir],
      ["file:///x", sha, "/abs", dir],
      ["file:///x", sha, "a/../b", dir],
    ]) {
      const run = await runWithArgs(INSTALL, args);
      assert.equal(run.code, 2, args.join(" "));
    }
  });
});

describe("scripts/hyperlink.sh", () => {
  const HYPERLINK = fileURLToPath(new URL("../../scripts/hyperlink.sh", import.meta.url));

  for (const [system, machine] of [
    ["Linux", "aarch64"],
    ["MINGW64_NT-10.0", "x86_64"],
  ] as const) {
    test(`${system} on ${machine}: no prebuilt binary, exit 2 before any download`, async () => {
      const uname = await stubs({
        uname: `case $1 in -s) echo '${system}' ;; -m) echo '${machine}' ;; esac`,
        curl: "echo curl-called; exit 9",
      });
      const run = await runWithArgs(HYPERLINK, ["./build"], {
        PATH: `${uname}:${process.env["PATH"] ?? ""}`,
      });
      assert.equal(run.code, 2);
      assert.doesNotMatch(run.stdout, /curl-called/);
    });
  }
});
