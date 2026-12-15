// Fails when a job of the CI workflow is missing from the `needs` of its ci-gate job, the check
// master's ruleset requires: a job left out of `needs` could fail and the PR still merge. Jobs that
// run after the gate (they need ci-gate themselves) are left out. A prek hook runs it.
//
// Run: node .github/scripts/check-ci-needs.ts [.github/workflows/ci.yml]
import { readFileSync } from "node:fs";

export const GATE_JOB = "ci-gate";

export interface WorkflowJobs {
  readonly jobs: readonly string[];
  readonly needs: ReadonlyMap<string, readonly string[]>;
}

/**
 * The job ids of a workflow and the `needs` of each, read from the YAML text. It reads the
 * layout the repository's workflows use: two-space indents, `needs:` as an inline list, one id, or
 * a block list of `- id` lines.
 */
export function readJobs(text: string): WorkflowJobs {
  const lines = text.split("\n");
  const start = lines.indexOf("jobs:");
  if (start === -1) {
    throw new Error("the workflow has no top-level jobs: key");
  }
  const jobs: string[] = [];
  const needs = new Map<string, string[]>();
  let current: string | undefined;
  let inBlockList = false;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) {
      break;
    }
    const job = /^ {2}([\w-]+):\s*$/.exec(line)?.[1];
    if (job !== undefined) {
      current = job;
      jobs.push(job);
      needs.set(job, []);
      inBlockList = false;
      continue;
    }
    if (current === undefined) {
      continue;
    }
    const own = needs.get(current) ?? [];
    const item = inBlockList ? /^ {6}- ([\w-]+)\s*(?:#.*)?$/.exec(line)?.[1] : undefined;
    if (item !== undefined) {
      own.push(item);
      continue;
    }
    inBlockList = false;
    const value = /^ {4}needs:\s*(.*?)\s*(?:#.*)?$/.exec(line)?.[1];
    if (value === undefined) {
      continue;
    }
    if (value === "") {
      inBlockList = true;
    } else if (value.startsWith("[") && value.endsWith("]")) {
      own.push(
        ...value
          .slice(1, -1)
          .split(",")
          .map((id) => id.trim())
          .filter((id) => id !== ""),
      );
    } else {
      own.push(value);
    }
  }
  return { jobs, needs };
}

/** The jobs that the gate does not need, apart from the gate and the jobs that run after it. */
export function missingNeeds(text: string): string[] {
  const { jobs, needs } = readJobs(text);
  const gateNeeds = needs.get(GATE_JOB);
  if (gateNeeds === undefined) {
    throw new Error(`the workflow has no ${GATE_JOB} job`);
  }
  return jobs.filter(
    (job) =>
      job !== GATE_JOB && !gateNeeds.includes(job) && !(needs.get(job) ?? []).includes(GATE_JOB),
  );
}

if (import.meta.main) {
  const file = process.argv[2] ?? ".github/workflows/ci.yml";
  const missing = missingNeeds(readFileSync(file, "utf8"));
  if (missing.length > 0) {
    console.error(
      `${file}: ${GATE_JOB} does not need ${missing.join(", ")}. Add them to its needs.`,
    );
    process.exitCode = 1;
  } else {
    console.log(`${file}: ${GATE_JOB} needs every other job.`);
  }
}
