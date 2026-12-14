/* oxlint-disable max-lines -- one test file per module, next to it, like the module. */
// Tests for security-slack.ts. Slack is never called: fetch is a stub that records each
// request, or sends it to a listener on 127.0.0.1. Run: node --test .github/scripts/*.test.ts
// A request that never ends fails its test after 5 s instead of hanging the run.
// The workflow scripts' tests run them with bash and jq, with stubs for the scanners.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  buildVerifiedSecretsPayload,
  buildWeeklyPayload,
  codeSpan,
  compareVersions,
  escapeMrkdwn,
  main,
  parseWebhookUrl,
  postToSlack,
  readAuditReport,
  runContext,
  SLACK_MAX_RETRY_AFTER_MS,
  type AuditReport,
  type Block,
  type Env,
  type Fetch,
  type SlackPayload,
  type WeeklyRun,
} from "./security-slack.ts";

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
      `echo 'Scanned package-lock.json file and found ${osv} packages' >&2\nexit 1`,
  });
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

describe("main", { timeout: 5000 }, () => {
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
  });
});
