#!/usr/bin/env node
/**
 * Prints the contrast table in src/css/tokens.scss and fails when a text colour drops below
 * WCAG AA (4.5:1) on any surface it is used on. Reads the values from the file itself.
 *
 *   node scripts/token-contrast.mts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Rgb = readonly [number, number, number];

const source = readFileSync(join(import.meta.dirname, "../src/css/tokens.scss"), "utf8");

function block(name: string): string {
  const start = source.indexOf(`@mixin ${name} {`);
  return source.slice(start, source.indexOf("\n}", start));
}

function hex(value: string): Rgb {
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function token(css: string, name: string): Rgb {
  const found = new RegExp(`--pm-${name}: (#[0-9a-f]{6})`).exec(css)?.[1];
  if (found) {
    return hex(found);
  }
  const channels = new RegExp(`--pm-${name}-rgb: (\\d+) (\\d+) (\\d+)`).exec(css);
  if (!channels) {
    throw new Error(`token-contrast: --pm-${name} not found`);
  }
  return [Number(channels[1]), Number(channels[2]), Number(channels[3])];
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ["text", "text-2", "text-muted", "link", "link-hover", "success", "warning", "danger"];
const failures: string[] = [];

function table(title: string, css: string, surfaces: readonly Rgb[]): void {
  console.log(`//   ${title}`);
  for (const name of TEXT) {
    const cells = surfaces.map((surface) => ratio(token(css, name), surface));
    console.log(`//   ${name.padEnd(12)}${cells.map((c) => c.toFixed(2).padStart(7)).join("")}`);
    if (cells.some((c) => c < 4.5)) {
      failures.push(`${title}: --pm-${name}`);
    }
  }
}

const names = ["bg", "surface-1", "surface-2", "surface-3"];
const light = block("light");
const night = block("night");
const raised = source.slice(source.indexOf("// Night stands one step above graphite"));
const nightBand = [
  hex(/--pm-night: (#[0-9a-f]{6})/.exec(source)?.[1] ?? "#000000"),
  ...names.slice(1).map((name) => token(raised, name)),
];

table(
  "Light",
  light,
  names.map((name) => token(light, name)),
);
table(
  "Graphite (dark mode, code, footer)",
  night,
  names.map((name) => token(night, name)),
);
table("Night (navbar, landing hero)", night, nightBand);

if (failures.length > 0) {
  console.error(`token-contrast: below 4.5:1\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
