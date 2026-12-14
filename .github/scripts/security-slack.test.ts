/* oxlint-disable max-lines -- one test file per module, next to it, like the module. */
// Tests for security-slack.ts. Slack is never called: fetch is a stub that records each
// request, or sends it to a listener on 127.0.0.1. Run: node --test .github/scripts/*.test.ts
// A request that never ends fails its test after 5 s instead of hanging the run.
// The workflow scripts' tests run them with bash and jq, with stubs for the scanners.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  buildGateFailurePayload,
  buildVerifiedSecretsPayload,
  buildWeeklyPayload,
  codeSpan,
  compareVersions,
  escapeMrkdwn,
  main,
  mergeAdvisories,
  parseWebhookUrl,
  postToSlack,
  readAuditReport,
  runContext,
  SLACK_MAX_RETRY_AFTER_MS,
  type Advisory as AuditAdvisory,
  type AuditReport,
  type Block,
  type Env,
  type Fetch,
  type SlackPayload,
  type WeeklyRun,
} from "./security-slack.ts";
import { auditGate, blockingAdvisories } from "./audit-gate.ts";
import { missingNeeds } from "./check-ci-needs.ts";

const FIXTURES = fileURLToPath(new URL("testdata/security-slack/", import.meta.url));
const SECRET_PATH = "T0SECRET/B0SECRET/xoxWebhookSecretToken123";
const WEBHOOK = `https://hooks.slack.com/services/${SECRET_PATH}`;
const SHA = "3c987ef536da875237895040797b793b375a86ea";
const RUNNER: Env = {
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_REPOSITORY: "permitio/docs",
  GITHUB_RUN_ID: "42",
  GITHUB_SHA: SHA,
  GITHUB_REF_NAME: "master",
};
const CONTEXT = runContext(RUNNER);
const RUN_LINK = "<https://github.com/permitio/docs/actions/runs/42|View the run>";

const temporary: string[] = [];
after(async () => {
  await Promise.all(temporary.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "security-slack-"));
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
  "osv-scanner.json": { results: [] },
};

function weeklyRun(overrides: Partial<WeeklyRun> = {}): WeeklyRun {
  return {
    context: CONTEXT,
    audit: {
      result: "success",
      report: { state: "read", pnpmPackages: 1862, osvPackages: 1642, advisories: [] },
    },
    gitleaks: { result: "success", findings: 0 },
    trufflehog: { result: "success", verified: 0 },
    dependabot: { open: 0, oldestDays: null },
    ...overrides,
  };
}

function sectionText(block: Block | undefined): string {
  assert.ok(block !== undefined && "text" in block, "a section with text");
  return block.text.text;
}

function fields(payload: SlackPayload): string[] {
  const block = payload.blocks[1];
  assert.ok(block !== undefined && "fields" in block, "the second block holds the fields");
  return block.fields.map((field) => field.text);
}

function contextText(payload: SlackPayload): string {
  const block = payload.blocks.at(-1);
  assert.ok(block !== undefined && block.type === "context", "the last block is the context");
  return block.elements.map((element) => element.text).join(" ");
}

interface Recorded {
  readonly url: string;
  readonly init: RequestInit;
}

/** A fetch stand-in that answers from a list, in order, and records each request. */
function stubFetch(answers: readonly (Response | Error)[]): { fetch: Fetch; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const fetch: Fetch = (url, init) => {
    calls.push({ url: url.href, init });
    const answer = answers[calls.length - 1];
    if (answer === undefined) {
      return Promise.reject(new Error("no more answers"));
    }
    if (answer instanceof Error) {
      return Promise.reject(answer);
    }
    return Promise.resolve(answer);
  };
  return { fetch, calls };
}

async function runMain(env: Env, answers: readonly (Response | Error)[] = []) {
  const stub = stubFetch(answers);
  const logs: string[] = [];
  const sleeps: number[] = [];
  const code = await main({
    env: { ...RUNNER, ...env },
    fetch: stub.fetch,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    log: (line) => logs.push(line),
  });
  // Whatever happened, the webhook's secret part is never printed.
  for (const line of logs) {
    assert.ok(!line.includes(SECRET_PATH), `the log holds the webhook: ${line}`);
  }
  return { code, logs, calls: stub.calls, sleeps };
}

const WEEKLY_ENV: Env = {
  SLACK_NOTICE: "weekly",
  SECURITY_SLACK_WEBHOOK_URL: WEBHOOK,
  AUDIT_DIR: join(FIXTURES, "findings"),
  AUDIT_RESULT: "failure",
  GITLEAKS_RESULT: "success",
  GITLEAKS_FINDINGS: "1",
  TRUFFLEHOG_RESULT: "success",
  TRUFFLEHOG_VERIFIED: "0",
  DEPENDABOT_OPEN: "3",
  DEPENDABOT_OLDEST_DAYS: "9",
};

/** A sleep stand-in that records each wait. */
function recordSleep(sleeps: number[]): (ms: number) => Promise<void> {
  return (ms) => {
    sleeps.push(ms);
    return Promise.resolve();
  };
}

function noSleep(): Promise<void> {
  return Promise.resolve();
}

function rateLimited(retryAfter?: string): Response {
  return new Response("rate_limited", {
    status: 429,
    headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
  });
}

/** A fetch stand-in that never answers, until the request is aborted. */
const hang: Fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function postLocally(env: Env, port: number) {
  const logs: string[] = [];
  const code = await main({
    env: { ...RUNNER, ...env },
    // The real fetch, sent to the listener instead of hooks.slack.com.
    fetch: (url, init) => fetch(`http://127.0.0.1:${port}${url.pathname}`, init),
    sleep: async () => {},
    log: (line) => logs.push(line),
  });
  return { code, logs };
}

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
    pnpm: `cat '${join(FIXTURES, "findings", "pnpm-audit.json")}'\nexit 1`,
    "osv-scanner":
      `cat '${join(FIXTURES, "findings", "osv-scanner.json")}'\n` +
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

/** The weekly notice's blocks, as JSON, for this Dependabot queue. */
function dependabotBlocks(dependabot: WeeklyRun["dependabot"]): string {
  return JSON.stringify(buildWeeklyPayload(weeklyRun({ dependabot })).blocks);
}

describe("escapeMrkdwn", () => {
  test("escapes &, < and > so text can neither link nor ping", () => {
    assert.equal(
      escapeMrkdwn("<!channel> & <https://x|y>"),
      "&lt;!channel&gt; &amp; &lt;https://x|y&gt;",
    );
  });

  test("turns formatting characters into lookalikes", () => {
    assert.equal(
      escapeMrkdwn("`a` *b* _c_ ~d~"),
      "\u2019a\u2019 \u2217b\u2217 \uFF3Fc\uFF3F \uFF5Ed\uFF5E",
    );
  });

  test("keeps text on one line and drops invisible characters", () => {
    assert.equal(escapeMrkdwn("a\nb\r\n\tc\u2028d\u202Ee\u200Bf"), "a b c def");
  });

  test("breaks @channel, @here and @everyone", () => {
    assert.equal(
      escapeMrkdwn("@channel @Here @everyone"),
      "@\u200Bchannel @\u200BHere @\u200Beveryone",
    );
  });

  test("cuts long text before escaping", () => {
    assert.equal(escapeMrkdwn("<".repeat(5), 3), "&lt;&lt;&lt;…");
  });
});

describe("codeSpan", () => {
  test("keeps _, * and ~, which Slack does not format in a code span", () => {
    assert.equal(codeSpan("string_decoder *a* ~b~"), "`string_decoder *a* ~b~`");
  });

  test("a backtick cannot close the span, and <, > and & neither ping nor link", () => {
    assert.equal(codeSpan("a`<!channel>&b"), "`a\u2019&lt;!channel&gt;&amp;b`");
  });

  test("keeps text on one line, breaks @here, and cuts long text", () => {
    assert.equal(codeSpan("a\nb @here"), "`a b @\u200Bhere`");
    assert.equal(codeSpan("abcdef", 3), "`abc…`");
  });
});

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
    const report = await readAuditReport(join(FIXTURES, "findings"));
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

describe("buildWeeklyPayload", () => {
  test("all pass", () => {
    const payload = buildWeeklyPayload(weeklyRun());
    assert.equal(
      payload.text,
      ":white_check_mark: Weekly security scan of permitio/docs: all clear.",
    );
    assert.equal(
      sectionText(payload.blocks[0]),
      ":white_check_mark: *Weekly security scan of permitio/docs*: all clear.",
    );
    assert.deepEqual(fields(payload), [
      "*Dependency audit*\n:white_check_mark: No known advisory. " +
        "pnpm audit read 1862 packages, osv-scanner 1642.",
      "*TruffleHog (verified secrets)*\n:white_check_mark: No verified secret in the history.",
      "*gitleaks (whole history)*\n:white_check_mark: No finding in the history.",
      "*Dependabot queue*\n:white_check_mark: No open pull request.",
    ]);
    assert.equal(payload.blocks.length, 3, "no package section");
    assert.equal(
      contextText(payload),
      "Branch `master` · " +
        `Commit <https://github.com/permitio/docs/commit/${SHA}|3c987ef> · ${RUN_LINK}`,
    );
    assert.equal(payload.unfurl_links, false);
    assert.equal(payload.unfurl_media, false);
  });

  test("advisories: one line per package with a HIGH/CRITICAL advisory", async () => {
    const report = await readAuditReport(join(FIXTURES, "findings"));
    const payload = buildWeeklyPayload(weeklyRun({ audit: { result: "failure", report } }));
    assert.equal(
      sectionText(payload.blocks[0]),
      ":rotating_light: *Weekly security scan of permitio/docs*: 22 HIGH/CRITICAL advisories.",
    );
    assert.equal(
      fields(payload)[0],
      "*Dependency audit*\n:rotating_light: *22 HIGH/CRITICAL* of 42 advisories. " +
        "pnpm audit read 1647 packages, osv-scanner 1647.",
    );
    assert.equal(
      sectionText(payload.blocks[2]),
      [
        "*Packages with a HIGH/CRITICAL advisory*",
        "• `brace-expansion` 1.1.11 — 5 advisories (HIGH worst) — upgrade to `1.1.20`",
        "• `cross-spawn` 7.0.6 — 3 advisories (CRITICAL worst) — upgrade to `7.1.1`",
        "• `dompurify` 3.4.15 — 1 advisory (HIGH worst) — upgrade to `3.5.0`",
        "• `joi` 17.13.8 — 1 advisory (HIGH worst) — upgrade to `17.13.9`",
        "• `lodash-es` 4.17.23 — 1 advisory (HIGH worst) — upgrade to `4.18.0`",
        "• `source-map-js` 1.2.1 — 1 advisory (HIGH worst) — upgrade to `1.2.2`",
        "• `tinypool` 1.1.1 — 2 advisories (CRITICAL worst) — upgrade to `2.1.2`",
        "• `websocket-driver` 0.7.5 — 8 advisories (CRITICAL worst) — upgrade to `0.8.3`",
      ].join("\n"),
    );
  });

  test("advisories, none HIGH/CRITICAL: every package, and untrusted text escaped", () => {
    const report: AuditReport = {
      state: "read",
      pnpmPackages: 12,
      osvPackages: 12,
      advisories: [
        {
          package: "lib`*",
          version: null,
          range: ">=1.0.0 <1.4.2",
          ids: ["GHSA-a"],
          severity: "MODERATE",
          fixed: null,
        },
      ],
    };
    const payload = buildWeeklyPayload(weeklyRun({ audit: { result: "failure", report } }));
    assert.equal(
      sectionText(payload.blocks[0]),
      ":large_orange_diamond: *Weekly security scan of permitio/docs*: 1 advisory.",
    );
    assert.equal(
      sectionText(payload.blocks[2]),
      "*Packages with an advisory*\n" +
        "• `lib\u2019*` &gt;=1.0.0 &lt;1.4.2 — " +
        "1 advisory (MODERATE worst) — no known fix",
    );
  });

  test("a fix for some of a package's advisories says how many have none", () => {
    const advisory = {
      package: "pkg",
      version: "1.0.0",
      range: null,
      severity: "HIGH" as const,
    };
    const report: AuditReport = {
      state: "read",
      pnpmPackages: 1,
      osvPackages: 1,
      advisories: [
        { ...advisory, ids: ["GHSA-1"], fixed: "1.0.2" },
        { ...advisory, ids: ["GHSA-2"], fixed: "1.0.1" },
        { ...advisory, ids: ["GHSA-3"], fixed: null },
      ],
    };
    const payload = buildWeeklyPayload(weeklyRun({ audit: { result: "failure", report } }));
    assert.equal(
      sectionText(payload.blocks[2]),
      "*Packages with a HIGH/CRITICAL advisory*\n" +
        "• `pkg` 1.0.0 — 3 advisories (HIGH worst) — " +
        "upgrade to `1.0.2` (1 advisory with no known fix)",
    );
  });

  test("a package name reads as it is spelled in its code span", () => {
    const report: AuditReport = {
      state: "read",
      pnpmPackages: 1,
      osvPackages: 1,
      advisories: [
        {
          package: "string_decoder",
          version: "1.1.1",
          range: null,
          ids: ["GHSA-x"],
          severity: "LOW",
          fixed: "1.3.0_beta",
        },
      ],
    };
    const payload = buildWeeklyPayload(weeklyRun({ audit: { result: "failure", report } }));
    assert.match(
      sectionText(payload.blocks[2]),
      /^• `string_decoder` 1\.1\.1 — .*`1\.3\.0_beta`$/m,
    );
  });

  test("more than ten packages: ten lines, then how many more", () => {
    const advisories = Array.from({ length: 12 }, (_, index) => ({
      package: `pkg-${String(index).padStart(2, "0")}`,
      version: "1.0.0",
      range: null,
      ids: [`GHSA-${index}`],
      severity: "CRITICAL" as const,
      fixed: null,
    }));
    const report: AuditReport = { state: "read", pnpmPackages: 1, osvPackages: 1, advisories };
    const lines = sectionText(
      buildWeeklyPayload(weeklyRun({ audit: { result: "failure", report } })).blocks[2],
    ).split("\n");
    assert.equal(lines.filter((line) => line.startsWith("• ")).length, 10);
    assert.equal(lines.at(-1), "…and 2 more.");
  });

  test("the audit left no report", () => {
    const payload = buildWeeklyPayload(
      weeklyRun({ audit: { result: "failure", report: { state: "missing" } } }),
    );
    assert.equal(
      sectionText(payload.blocks[0]),
      ":warning: *Weekly security scan of permitio/docs*: a scan that did not complete.",
    );
    assert.equal(
      fields(payload)[0],
      "*Dependency audit*\n:warning: Did not complete (job failure). " +
        "It left no report, so a quiet " +
        "run is not evidence of a clean lockfile.",
    );
  });

  test("the reports were written but not downloaded", () => {
    const payload = buildWeeklyPayload(
      weeklyRun({ audit: { result: "failure", report: { state: "not-downloaded" } } }),
    );
    assert.equal(
      sectionText(payload.blocks[0]),
      ":warning: *Weekly security scan of permitio/docs*: " +
        "audit reports that could not be downloaded.",
    );
    assert.equal(
      fields(payload)[0],
      "*Dependency audit*\n:warning: It wrote its reports (job failure), but they could not " +
        "be downloaded, so its findings are not listed here. The run's audit job has them.",
    );
  });

  test("an unreadable report", () => {
    const report: AuditReport = { state: "unreadable", reason: "a <report> is not JSON" };
    const payload = buildWeeklyPayload(weeklyRun({ audit: { result: "success", report } }));
    assert.equal(
      fields(payload)[0],
      "*Dependency audit*\n:warning: Its report could not be read: a &lt;report&gt; is not JSON.",
    );
  });

  test("TruffleHog verified secrets", () => {
    const payload = buildWeeklyPayload(
      weeklyRun({ trufflehog: { result: "failure", verified: 2 } }),
    );
    assert.equal(
      sectionText(payload.blocks[0]),
      ":rotating_light: *Weekly security scan of permitio/docs*: 2 verified secrets.",
    );
    assert.equal(
      fields(payload)[1],
      "*TruffleHog (verified secrets)*\n:rotating_light: 2 secrets in the history still work. " +
        "Where each one is was posted before this message; the run's log says if that post " +
        "failed. Revoke each one where it was issued.",
    );
  });

  test("TruffleHog verified a secret but did not complete: the secret comes first", () => {
    const payload = buildWeeklyPayload(
      weeklyRun({ trufflehog: { result: "failure", verified: 1 } }),
    );
    assert.equal(
      sectionText(payload.blocks[0]),
      ":rotating_light: *Weekly security scan of permitio/docs*: 1 verified secret.",
    );
    assert.match(
      fields(payload)[1] ?? "",
      /\n:rotating_light: 1 secret in the history still works\./,
    );
  });

  for (const verified of [0, null]) {
    test(`TruffleHog failed with ${String(verified)} verified: it did not complete`, () => {
      const payload = buildWeeklyPayload(
        weeklyRun({ trufflehog: { result: "failure", verified } }),
      );
      assert.equal(
        sectionText(payload.blocks[0]),
        ":warning: *Weekly security scan of permitio/docs*: a scan that did not complete.",
      );
      assert.equal(
        fields(payload)[1],
        "*TruffleHog (verified secrets)*\n:warning: Did not complete: the history was not " +
          "scanned. The run's log says why.",
      );
    });
  }

  test("TruffleHog cancelled", () => {
    const payload = buildWeeklyPayload(
      weeklyRun({ trufflehog: { result: "cancelled", verified: null } }),
    );
    assert.match(sectionText(payload.blocks[0]), /^:warning: .*a scan that did not complete\.$/);
    assert.equal(
      fields(payload)[1],
      "*TruffleHog (verified secrets)*\n:warning: Cancelled: the history was not scanned.",
    );
  });

  test("gitleaks failed", () => {
    const payload = buildWeeklyPayload(
      weeklyRun({ gitleaks: { result: "failure", findings: null } }),
    );
    assert.match(sectionText(payload.blocks[0]), /^:warning: /);
    assert.equal(
      fields(payload)[2],
      "*gitleaks (whole history)*\n:x: failure: the history was not scanned.",
    );
  });

  test("gitleaks findings to review", () => {
    const payload = buildWeeklyPayload(weeklyRun({ gitleaks: { result: "success", findings: 3 } }));
    assert.equal(
      sectionText(payload.blocks[0]),
      ":large_orange_diamond: *Weekly security scan of permitio/docs*: " +
        "3 gitleaks findings to review.",
    );
    assert.equal(
      fields(payload)[2],
      "*gitleaks (whole history)*\n:mag: 3 findings in code scanning to review.",
    );
  });

  test("gitleaks findings next to advisories: both in the headline", () => {
    const report: AuditReport = {
      state: "read",
      pnpmPackages: 1,
      osvPackages: 1,
      advisories: [
        { package: "p", version: "1.0.0", range: null, ids: ["G"], severity: "LOW", fixed: null },
      ],
    };
    const payload = buildWeeklyPayload(
      weeklyRun({
        audit: { result: "failure", report },
        gitleaks: { result: "success", findings: 1 },
      }),
    );
    assert.equal(
      sectionText(payload.blocks[0]),
      ":large_orange_diamond: *Weekly security scan of permitio/docs*: " +
        "1 advisory, 1 gitleaks finding to review.",
    );
  });

  test("gitleaks scanned but its upload to code scanning failed", () => {
    const payload = buildWeeklyPayload(weeklyRun({ gitleaks: { result: "failure", findings: 2 } }));
    assert.equal(
      sectionText(payload.blocks[0]),
      ":warning: *Weekly security scan of permitio/docs*: 2 gitleaks findings to review, " +
        "a gitleaks upload to code scanning that did not finish.",
    );
    assert.equal(
      fields(payload)[2],
      "*gitleaks (whole history)*\n:warning: 2 findings in the history, but the upload to " +
        "code scanning did not finish (job failure), so its alerts are not up to date.",
    );
  });

  test("gitleaks found nothing but its upload failed", () => {
    const payload = buildWeeklyPayload(weeklyRun({ gitleaks: { result: "failure", findings: 0 } }));
    assert.equal(
      sectionText(payload.blocks[0]),
      ":warning: *Weekly security scan of permitio/docs*: " +
        "a gitleaks upload to code scanning that did not finish.",
    );
    assert.match(fields(payload)[2] ?? "", /\n:warning: No finding in the history, but /);
  });

  test("a branch name cannot format, link or ping", () => {
    const context = runContext({ ...RUNNER, GITHUB_REF_NAME: "x`<!here>&*" });
    assert.match(
      contextText(buildWeeklyPayload(weeklyRun({ context }))),
      /^Branch `x\u2019&lt;!here&gt;&amp;\*` · /,
    );
  });
});

describe("buildVerifiedSecretsPayload", () => {
  test("long lines: as many as fit in a section's 3000 characters, then how many more", () => {
    const locations = Array.from(
      { length: 20 },
      (_, index) => `• ${String(index)}${"x".repeat(400)}`,
    );
    const text = sectionText(buildVerifiedSecretsPayload(CONTEXT, locations).blocks[1]);
    assert.ok(text.length <= 3000, `the section holds ${text.length} characters`);
    const lines = text.split("\n");
    assert.equal(lines.filter((line) => line.startsWith("• ")).length, 9);
    assert.equal(lines.at(-1), "…and 11 more.");
  });

  test("one escaped line per location, then the run", () => {
    const payload = buildVerifiedSecretsPayload(CONTEXT, [
      "• AWS (AKIA****): docs/a.mdx, line 3, commit 0123456789ab",
      "• Slack: <!channel> `x`.md, line 9, commit abcdef012345",
    ]);
    assert.equal(
      payload.text,
      ":rotating_light: TruffleHog verified 2 secrets that still work in permitio/docs. " +
        "Revoke each one where it was issued.",
    );
    assert.equal(
      sectionText(payload.blocks[1]),
      "• AWS (AKIA\u2217\u2217\u2217\u2217): docs/a.mdx, line 3, commit 0123456789ab\n" +
        "• Slack: &lt;!channel&gt; \u2019x\u2019.md, line 9, commit abcdef012345",
    );
    assert.match(contextText(payload), /View the run>$/);
  });
});

describe("parseWebhookUrl", () => {
  test("takes only https://hooks.slack.com/services/ URLs", () => {
    assert.ok(parseWebhookUrl(WEBHOOK) !== null);
    for (const raw of [
      "http://hooks.slack.com/services/T/B/x",
      "https://hooks.slack.com.evil.example/services/T/B/x",
      "https://hooks.slack.com:8443/services/T/B/x",
      "https://user:pass@hooks.slack.com/services/T/B/x",
      "https://hooks.slack.com/workflows/T/B/x",
      "not a url",
    ]) {
      assert.equal(parseWebhookUrl(raw), null, raw);
    }
  });
});

describe("postToSlack", { timeout: 5000 }, () => {
  const webhook = new URL(WEBHOOK);
  const payload = buildWeeklyPayload(weeklyRun());
  test("posts the payload as JSON, with no redirects and a timeout", async () => {
    const stub = stubFetch([new Response("ok")]);
    await postToSlack(webhook, payload, { fetch: stub.fetch, sleep: noSleep });
    assert.equal(stub.calls.length, 1);
    const [call] = stub.calls;
    assert.equal(call?.url, WEBHOOK);
    assert.equal(call?.init.method, "POST");
    assert.equal(call?.init.redirect, "error");
    assert.ok(call?.init.signal instanceof AbortSignal);
    assert.deepEqual(call?.init.headers, { "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(String(call?.init.body)), payload);
  });

  test("a 4xx fails at once, with Slack's error code", async () => {
    const stub = stubFetch([new Response("no_service", { status: 404 })]);
    await assert.rejects(postToSlack(webhook, payload, { fetch: stub.fetch, sleep: noSleep }), {
      name: "SlackPostError",
      message: "Slack answered 404 (no_service). Check the SECURITY_SLACK_WEBHOOK_URL secret.",
    });
    assert.equal(stub.calls.length, 1);
  });

  test("a body that is not an error code is left out: it could echo the URL", async () => {
    const stub = stubFetch([new Response(`<html>${WEBHOOK}</html>`, { status: 403 })]);
    await assert.rejects(postToSlack(webhook, payload, { fetch: stub.fetch, sleep: noSleep }), {
      message: "Slack answered 403. Check the SECURITY_SLACK_WEBHOOK_URL secret.",
    });
  });

  test("a 5xx is tried three times, then fails", async () => {
    const sleeps: number[] = [];
    const stub = stubFetch([500, 502, 503].map((status) => new Response("", { status })));
    await assert.rejects(
      postToSlack(webhook, payload, {
        fetch: stub.fetch,
        sleep: recordSleep(sleeps),
      }),
      { message: "Slack answered 503, after 3 attempts." },
    );
    assert.equal(stub.calls.length, 3);
    assert.deepEqual(sleeps, [2000, 4000]);
  });

  test("a 429 then a 200 posts", async () => {
    const stub = stubFetch([new Response("rate_limited", { status: 429 }), new Response("ok")]);
    await postToSlack(webhook, payload, { fetch: stub.fetch, sleep: noSleep });
    assert.equal(stub.calls.length, 2);
  });

  for (const [retryAfter, expected] of [
    ["5", [5000, 4000]],
    ["120", [SLACK_MAX_RETRY_AFTER_MS, 4000]],
    ["0", [0, 4000]],
    ["Wed, 21 Oct 2026 07:28:00 GMT", [2000, 4000]],
    ["-3", [2000, 4000]],
  ] as const) {
    test(`a 429 with Retry-After ${retryAfter} waits ${expected[0]} ms`, async () => {
      const sleeps: number[] = [];
      const stub = stubFetch([rateLimited(retryAfter), rateLimited(), rateLimited()]);
      await assert.rejects(
        postToSlack(webhook, payload, {
          fetch: stub.fetch,
          sleep: recordSleep(sleeps),
        }),
        { message: "Slack answered 429 (rate_limited), after 3 attempts." },
      );
      assert.deepEqual(sleeps, expected);
    });
  }

  test("a timeout: Slack does not answer in time", async () => {
    await assert.rejects(
      postToSlack(webhook, payload, { fetch: hang, sleep: noSleep, timeoutMs: 20 }),
      {
        message: "Slack did not answer within 0.02 s, after 3 attempts.",
      },
    );
  });

  test("a network error names its code, never the URL", async () => {
    const error = new TypeError(`fetch failed for ${WEBHOOK}`, {
      cause: Object.assign(new Error(`connect ECONNREFUSED ${WEBHOOK}`), { code: "ECONNREFUSED" }),
    });
    const stub = stubFetch([error, error, error]);
    await assert.rejects(postToSlack(webhook, payload, { fetch: stub.fetch, sleep: noSleep }), {
      message: "the request to Slack failed: TypeError (ECONNREFUSED), after 3 attempts.",
    });
  });
});

describe("buildWeeklyPayload: the Dependabot queue", () => {
  test("an empty queue, a queue and its oldest age, a stale queue", () => {
    assert.match(dependabotBlocks({ open: 0, oldestDays: null }), /No open pull request\./);
    assert.match(
      dependabotBlocks({ open: 1, oldestDays: 2 }),
      /:inbox_tray: 1 open pull request, the oldest 2 days old\./,
    );
    assert.match(
      dependabotBlocks({ open: 4, oldestDays: 8 }),
      /:warning: 4 open pull requests, the oldest 8 days old\./,
    );
  });

  test("not counted", () => {
    assert.match(
      dependabotBlocks({ open: null, oldestDays: null }),
      /Not counted: the run says why\./,
    );
  });
});

describe("buildGateFailurePayload", () => {
  test("names the branch, the repository and the run", () => {
    const payload = buildGateFailurePayload(CONTEXT, "failure");
    assert.equal(payload.text, ":x: CI failed on master in permitio/docs.");
    assert.match(JSON.stringify(payload.blocks), /View the run/);
  });

  test("a cancelled gate says so, and a branch name is escaped", () => {
    const context = runContext({ ...RUNNER, GITHUB_REF_NAME: "<!here>" });
    const payload = buildGateFailurePayload(context, "cancelled");
    assert.equal(payload.text, ":x: CI ended cancelled on &lt;!here&gt; in permitio/docs.");
  });
});

describe("main", { timeout: 5000 }, () => {
  test("gate-failure: posts to SECURITY_SLACK_WEBHOOK_URL", async () => {
    const { code, logs, calls } = await runMain(
      { SLACK_NOTICE: "gate-failure", GATE_RESULT: "failure", SECURITY_SLACK_WEBHOOK_URL: WEBHOOK },
      [new Response("ok")],
    );
    assert.equal(code, 0);
    assert.deepEqual(logs, ["Posted the gate-failure notice to Slack."]);
    assert.equal(calls.length, 1);
    assert.equal(String(calls[0]?.url), WEBHOOK);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.equal(body.text, ":x: CI failed on master in permitio/docs.");
  });

  test("gate-failure with no webhook: a warning, and nothing sent", async () => {
    const { code, logs, calls } = await runMain({
      SLACK_NOTICE: "gate-failure",
      GATE_RESULT: "failure",
      SECURITY_SLACK_WEBHOOK_URL: "",
    });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.match(
      logs[0] ?? "",
      /^::warning title=Slack not configured::SECURITY_SLACK_WEBHOOK_URL is not set on this repository, so the failed CI run on master was not posted\./,
    );
  });

  test("gate-failure with a result that is not a job result: an input error", async () => {
    const { code, logs } = await runMain({
      SLACK_NOTICE: "gate-failure",
      GATE_RESULT: "red",
      SECURITY_SLACK_WEBHOOK_URL: WEBHOOK,
    });
    assert.equal(code, 2);
    assert.match(logs[0] ?? "", /GATE_RESULT is "red"/);
  });

  test("an unknown notice: an input error that lists the notices", async () => {
    const { code, logs } = await runMain({
      SLACK_NOTICE: "daily",
      SECURITY_SLACK_WEBHOOK_URL: WEBHOOK,
    });
    assert.equal(code, 2);
    assert.match(
      logs[0] ?? "",
      /SLACK_NOTICE is not one of weekly, verified-secrets, gate-failure/,
    );
  });

  test("weekly: builds the notice and posts it", async () => {
    const { code, logs, calls } = await runMain(WEEKLY_ENV, [new Response("ok")]);
    assert.equal(code, 0);
    assert.deepEqual(logs, ["Posted the weekly notice to Slack."]);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.match(body.text, /22 HIGH\/CRITICAL advisories/);
  });

  test("no webhook: a warning, nothing read or sent, and the step passes", async () => {
    const { code, logs, calls } = await runMain({ ...WEEKLY_ENV, SECURITY_SLACK_WEBHOOK_URL: "" });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.deepEqual(logs, [
      "::warning title=Slack not configured::SECURITY_SLACK_WEBHOOK_URL is not set on this " +
        "repository, so the weekly audit result was not posted. " +
        "Add the secret to enable notifications.",
    ]);
  });

  test("a webhook that is not Slack's: an error, and nothing sent", async () => {
    const { code, logs, calls } = await runMain({
      ...WEEKLY_ENV,
      SECURITY_SLACK_WEBHOOK_URL: `https://example.com/services/${SECRET_PATH}`,
    });
    assert.equal(code, 1);
    assert.equal(calls.length, 0);
    assert.match(
      logs[0] ?? "",
      /^::error title=Slack post failed::SECURITY_SLACK_WEBHOOK_URL is not an https:/,
    );
  });

  test("Slack refuses: an error annotation, and exit 1", async () => {
    const { code, logs } = await runMain(WEEKLY_ENV, [
      new Response("invalid_token", { status: 403 }),
    ]);
    assert.equal(code, 1);
    assert.deepEqual(logs, [
      "::error title=Slack post failed::Slack answered 403 (invalid_token). " +
        "Check the SECURITY_SLACK_WEBHOOK_URL secret.",
    ]);
  });

  test("Slack is down: three attempts, then exit 1", async () => {
    const down = [500, 500, 500].map((status) => new Response("", { status }));
    const { code, calls, sleeps } = await runMain(WEEKLY_ENV, down);
    assert.equal(code, 1);
    assert.equal(calls.length, 3);
    assert.deepEqual(sleeps, [2000, 4000]);
  });

  test("weekly: TRUFFLEHOG_VERIFIED reaches the message", async () => {
    const { code, calls } = await runMain(
      { ...WEEKLY_ENV, TRUFFLEHOG_RESULT: "failure", TRUFFLEHOG_VERIFIED: "3" },
      [new Response("ok")],
    );
    assert.equal(code, 0);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.match(body.text, /, 3 verified secrets, /);
  });

  test("the audit wrote reports that are not in AUDIT_DIR: not downloaded", async () => {
    const { code, calls } = await runMain(
      { ...WEEKLY_ENV, AUDIT_DIR: await tempDir(), AUDIT_REPORTS: "true" },
      [new Response("ok")],
    );
    assert.equal(code, 0);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.match(body.text, /to review, audit reports that could not be downloaded\.$/);
  });

  test("AUDIT_REPORTS with reports in AUDIT_DIR: they are read", async () => {
    const { calls } = await runMain({ ...WEEKLY_ENV, AUDIT_REPORTS: "true" }, [new Response("ok")]);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.match(body.text, /22 HIGH\/CRITICAL advisories/);
  });

  test("the audit artifact is missing: posts that the audit did not complete", async () => {
    const { code, calls } = await runMain({ ...WEEKLY_ENV, AUDIT_DIR: await tempDir() }, [
      new Response("ok"),
    ]);
    assert.equal(code, 0);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.match(body.text, /a scan that did not complete/);
  });

  for (const [name, env] of [
    ["SLACK_NOTICE missing", { SLACK_NOTICE: "" }],
    ["a job result GitHub does not give", { AUDIT_RESULT: "passed" }],
    ["GITLEAKS_FINDINGS not a number", { GITLEAKS_FINDINGS: "1; rm" }],
    ["TRUFFLEHOG_VERIFIED not a number", { TRUFFLEHOG_VERIFIED: "-1" }],
    ["AUDIT_REPORTS not true", { AUDIT_REPORTS: "yes" }],
    ["GITHUB_SHA not a commit", { GITHUB_SHA: "main" }],
    ["GITHUB_SERVER_URL not https", { GITHUB_SERVER_URL: "http://github.com" }],
    ["AUDIT_DIR missing", { AUDIT_DIR: "" }],
  ] as const) {
    test(`an invalid input (${name}): exit 2, nothing sent`, async () => {
      const { code, logs, calls } = await runMain({ ...WEEKLY_ENV, ...env });
      assert.equal(code, 2);
      assert.equal(calls.length, 0);
      assert.match(logs[0] ?? "", /^::error title=Slack notice not built::/);
    });
  }

  test("verified-secrets: posts each location", async () => {
    const dir = await tempDir();
    const file = join(dir, "locations.txt");
    await writeFile(file, "• AWS (AKIA****): a.mdx, line 3, commit 0123456789ab\n");
    const { code, calls } = await runMain(
      {
        SLACK_NOTICE: "verified-secrets",
        SECURITY_SLACK_WEBHOOK_URL: WEBHOOK,
        LOCATIONS_FILE: file,
      },
      [new Response("ok")],
    );
    assert.equal(code, 0);
    const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
    assert.match(sectionText(body.blocks[1]), /^• AWS /);
    assert.equal(
      sectionText(body.blocks[0]),
      ":rotating_light: *TruffleHog verified 1 secret that still works in permitio/docs.* " +
        "Revoke each one where it was issued: removing it from the code does not, as it " +
        "stays in the history.",
    );
  });

  test("verified-secrets with no location: nothing to post", async () => {
    const { code, logs, calls } = await runMain({
      SLACK_NOTICE: "verified-secrets",
      SECURITY_SLACK_WEBHOOK_URL: WEBHOOK,
      LOCATIONS_FILE: join(await tempDir(), "absent.txt"),
    });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.deepEqual(logs, [
      "The scan wrote no location of a verified secret, so nothing is posted.",
    ]);
  });

  test("an error it does not expect is thrown, and does not hold the webhook", async () => {
    const logs: string[] = [];
    const run = main({
      env: {
        ...RUNNER,
        SLACK_NOTICE: "verified-secrets",
        SECURITY_SLACK_WEBHOOK_URL: WEBHOOK,
        // A directory: reading it fails with EISDIR, which is neither an input error nor
        // a refused post.
        LOCATIONS_FILE: await tempDir(),
      },
      fetch: stubFetch([]).fetch,
      sleep: async () => {},
      log: (line) => logs.push(line),
    });
    await assert.rejects(run, (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal((error as NodeJS.ErrnoException).code, "EISDIR");
      assert.ok(!String(error.stack).includes(SECRET_PATH), "the error holds the webhook");
      return true;
    });
    assert.deepEqual(logs, []);
  });

  test("verified-secrets with no webhook: the warning says how to see them", async () => {
    const dir = await tempDir();
    const file = join(dir, "locations.txt");
    await writeFile(file, "• AWS: a.mdx, line 3, commit 0123456789ab\n");
    const { code, logs, calls } = await runMain({
      SLACK_NOTICE: "verified-secrets",
      LOCATIONS_FILE: file,
    });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.match(
      logs[0] ?? "",
      /^::warning title=Slack not configured::.*LOCATIONS_FILE=\/dev\/stdout/,
    );
    assert.ok(!logs.join("\n").includes("a.mdx"), "the location stays out of the log");
  });
});

describe("posting to a listener on 127.0.0.1", { timeout: 5000 }, () => {
  interface Received {
    readonly path: string;
    readonly contentType: string | undefined;
    readonly body: unknown;
  }

  /**
   * A local stand-in for Slack: /refuse answers 404 no_service, /redirect a 302 to
   * /elsewhere on the same listener, any other path 200 ok.
   */
  async function listen(): Promise<{ port: number; received: Received[]; close: () => void }> {
    const received: Received[] = [];
    const server = createServer(async (request, response) => {
      received.push({
        path: request.url ?? "",
        contentType: request.headers["content-type"],
        body: JSON.parse(await readBody(request)) as unknown,
      });
      if (request.url?.endsWith("/redirect") ?? false) {
        const { port } = server.address() as AddressInfo;
        response.writeHead(302, { Location: `http://127.0.0.1:${port}/elsewhere` }).end();
        return;
      }
      const refused = request.url?.endsWith("/refuse") ?? false;
      response.writeHead(refused ? 404 : 200).end(refused ? "no_service" : "ok");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    return { port, received, close: () => server.close() };
  }

  test("the weekly notice arrives as the JSON payload", async () => {
    const listener = await listen();
    try {
      const { code, logs } = await postLocally(WEEKLY_ENV, listener.port);
      assert.equal(code, 0);
      assert.deepEqual(logs, ["Posted the weekly notice to Slack."]);
      assert.equal(listener.received.length, 1);
      const [request] = listener.received;
      assert.equal(request?.path, `/services/${SECRET_PATH}`);
      assert.equal(request?.contentType, "application/json");
      const report = await readAuditReport(join(FIXTURES, "findings"));
      const expected = buildWeeklyPayload({
        context: CONTEXT,
        audit: { result: "failure", report },
        gitleaks: { result: "success", findings: 1 },
        trufflehog: { result: "success", verified: 0 },
        dependabot: { open: 3, oldestDays: 9 },
      });
      // A JSON round trip, not a clone: it drops the undefined fields, as the posted JSON does.
      // oxlint-disable-next-line unicorn/prefer-structured-clone
      assert.deepEqual(request?.body, JSON.parse(JSON.stringify(expected)));
    } finally {
      listener.close();
    }
  });

  test("a redirect is not followed: the payload never leaves the webhook's path", async () => {
    const listener = await listen();
    try {
      const webhook = "https://hooks.slack.com/services/TFAKE/BFAKE/redirect";
      const { code, logs } = await postLocally(
        { ...WEEKLY_ENV, SECURITY_SLACK_WEBHOOK_URL: webhook },
        listener.port,
      );
      assert.equal(code, 1);
      assert.deepEqual(
        listener.received.map((request) => request.path),
        Array.from({ length: 3 }, () => "/services/TFAKE/BFAKE/redirect"),
        "three attempts, and nothing sent to /elsewhere",
      );
      assert.deepEqual(logs, [
        "::error title=Slack post failed::the request to Slack failed: TypeError, after 3 attempts.",
      ]);
    } finally {
      listener.close();
    }
  });

  test("a refused post exits 1 with Slack's error code", async () => {
    const listener = await listen();
    try {
      const webhook = "https://hooks.slack.com/services/TFAKE/BFAKE/refuse";
      const { code, logs } = await postLocally(
        { ...WEEKLY_ENV, SECURITY_SLACK_WEBHOOK_URL: webhook },
        listener.port,
      );
      assert.equal(code, 1);
      assert.equal(listener.received.length, 1, "a 4xx is not tried again");
      assert.deepEqual(logs, [
        "::error title=Slack post failed::Slack answered 404 (no_service). " +
          "Check the SECURITY_SLACK_WEBHOOK_URL secret.",
      ]);
    } finally {
      listener.close();
    }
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
      assert.equal(run.outputs, "reports=true\n");
      const report = await readAuditReport(reports);
      assert.equal(report.state, "read");
      assert.equal(report.pnpmPackages, 1647);
      assert.equal(report.osvPackages, 1642);
      assert.equal(report.advisories.length, 42);
    });

    test("a scanner that read no package: no reports, and no reports output", async () => {
      const reports = join(await tempDir(), "audit");
      const run = await runScript(
        "dependency-audit.sh",
        await scanners(0),
        { AUDIT_REPORT_DIR: reports },
        LOCKFILE,
      );
      assert.equal(run.code, 2);
      assert.equal(run.outputs, "");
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
      assert.equal(run.outputs, "");
      assert.deepEqual(await readAuditReport(reports), { state: "missing" });
    });

    test("pnpm audit findings alone fail the audit, one annotation each", async () => {
      const stubDir = await stubs({
        pnpm: `cat '${join(FIXTURES, "findings", "pnpm-audit.json")}'\nexit 1`,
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

    test("a verified secret: verified=1, its location, and the weekly headline", async () => {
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
      const verified = /^verified=(\d+)$/m.exec(run.outputs)?.[1] ?? "";
      const { calls } = await runMain(
        { ...WEEKLY_ENV, TRUFFLEHOG_RESULT: "failure", TRUFFLEHOG_VERIFIED: verified },
        [new Response("ok")],
      );
      const body = JSON.parse(String(calls[0]?.init.body)) as SlackPayload;
      assert.match(body.text, /, 1 verified secret, /);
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
    const code = await auditGate(join(FIXTURES, "findings"), (line) => {
      logs.push(line);
    });
    assert.equal(code, 1);
    const report = await readAuditReport(join(FIXTURES, "findings"));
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
