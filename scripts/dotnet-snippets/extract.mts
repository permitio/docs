// Collects the C# snippets of the docs in one file, obj/Snippets.cs, which Snippets.csproj
// compiles against the Permit package. `pnpm run snippets:dotnet` and the dotnet-snippets job of
// CI run both. An error of the compiler names the page and the line of the snippet.
//
// A snippet is a ```csharp block of a page in docs/, a .cs file in src/sdks/, or a text of
// src/components/elements/codeBlock.json whose name ends in _dotnet. It must compile as the
// Program.cs of a new console project, so it has every `using` that it needs. Only the client can
// be missing: a snippet that uses `permit` without creating it gets one.
//
// Words after ```csharp say what else a snippet is:
//
//   continues  The next part of the snippet before it on the page. Both are one program.
//   web        The code of an ASP.NET Core project (`dotnet new web`).
//   1.x        Version 1 of the SDK. Only the upgrade page can show it. It isn't compiled.
import fs from "node:fs";
import path from "node:path";

const UPGRADE_PAGE = "docs/sdk/dotnet/upgrade-from-v1.mdx";
const ELEMENTS_JSON = "src/components/elements/codeBlock.json";
// Without ".g.cs" at the end, which would turn off the nullable checks of the compiler.
const OUTPUT = "scripts/dotnet-snippets/obj/Snippets.cs";

// What `dotnet new web` imports in addition to a console project.
const WEB_USINGS = [
  "using System.Net.Http.Json;",
  "using Microsoft.AspNetCore.Builder;",
  "using Microsoft.AspNetCore.Hosting;",
  "using Microsoft.AspNetCore.Http;",
  "using Microsoft.AspNetCore.Routing;",
  "using Microsoft.Extensions.Configuration;",
  "using Microsoft.Extensions.DependencyInjection;",
  "using Microsoft.Extensions.Hosting;",
  "using Microsoft.Extensions.Logging;",
];

const FENCE = /^(?<indent>\s*)(?<ticks>`{3,}|~{3,})\s*(?<language>[^\s`]*)\s*(?<words>[^`]*)$/;
const CSHARP = /^(?:csharp|cs|c#|dotnet)$/i;
// Words that Docusaurus reads: title="Program.cs", {1,3-5} and showLineNumbers.
const DOCUSAURUS_WORD = /^(?:title=.*|\{.*|showLineNumbers.*)$/;
const USING = /^using (?:static )?[\w.]+(?: = [\w.<>]+)?;$/;
// A type, or the attribute or documentation in front of one. In a program, types come last.
const TYPE =
  /^(?:\[[A-Z]|\/\/\/|(?:(?:public|internal|file|sealed|static|abstract|partial|readonly) )*(?:class|record|struct|interface|enum) )/;
const OWN_CLIENT = /\bpermit = /;
const CLIENT_PARAMETER = /\bPermit permit\b/;

/** Lines that follow each other in a file. */
interface Lines {
  readonly file: string;
  readonly line: number;
  readonly text: readonly string[];
}

/** One or more snippets that are one program. */
interface Program {
  web: boolean;
  readonly usings: Set<string>;
  readonly body: Lines[];
  readonly types: Lines[];
}

const programs: Program[] = [];
const problems: string[] = [];
let oldSnippets = 0;

function filesIn(folder: string, extension: RegExp): string[] {
  return fs
    .readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => extension.test(name))
    .map((name) => path.join(folder, name))
    .toSorted();
}

function part(snippet: Lines, start: number, end: number): Lines[] {
  return start < end
    ? [{ ...snippet, line: snippet.line + start, text: snippet.text.slice(start, end) }]
    : [];
}

function add(program: Program, snippet: Lines): void {
  const lines = snippet.text;
  let body = 0;
  for (const [index, line] of lines.entries()) {
    if (USING.test(line)) {
      program.usings.add(line);
      body = index + 1;
    } else if (line !== "" && !line.startsWith("//")) {
      break;
    }
  }
  const type = lines.findIndex((line, index) => index >= body && TYPE.test(line));
  const types = type === -1 ? lines.length : type;
  program.body.push(...part(snippet, body, types));
  program.types.push(...part(snippet, types, lines.length));
}

function newProgram(snippet: Lines, web: boolean): void {
  const program: Program = { web, usings: new Set(), body: [], types: [] };
  programs.push(program);
  add(program, snippet);
}

/** Reads the words after ```csharp, and adds the snippet to the programs. */
function addOfPage(snippet: Lines, words: readonly string[], isFirst: boolean): void {
  const place = `${snippet.file}:${snippet.line - 1}`;
  const unknown = words.filter(
    (word) => !["continues", "web", "1.x"].includes(word) && !DOCUSAURUS_WORD.test(word),
  );
  if (unknown.length > 0) {
    problems.push(`${place}: unknown word after csharp: ${unknown.join(" ")}`);
  }
  if (words.includes("1.x")) {
    oldSnippets += 1;
    if (snippet.file !== UPGRADE_PAGE) {
      problems.push(`${place}: only ${UPGRADE_PAGE} can show version 1`);
    }
    return;
  }
  const previous = programs.at(-1);
  if (!words.includes("continues")) {
    newProgram(snippet, words.includes("web"));
  } else if (isFirst || previous === undefined) {
    problems.push(`${place}: there is no snippet before it on the page to continue`);
  } else {
    add(previous, snippet);
  }
}

function readPage(file: string): void {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  let snippetsOfPage = 0;
  let open: { ticks: string; indent: string; start: number; words: string[] | null } | null = null;
  for (const [index, line] of lines.entries()) {
    const { indent = "", ticks = "", language = "", words = "" } = FENCE.exec(line)?.groups ?? {};
    if (ticks === "") continue;
    if (open === null) {
      const isCSharp = CSHARP.test(language);
      if (isCSharp && language !== "csharp") {
        problems.push(`${file}:${index + 1}: write csharp in place of ${language}`);
      }
      open = {
        ticks,
        indent,
        start: index + 1,
        words: isCSharp ? words.split(/\s+/).filter((word) => word !== "") : null,
      };
    } else if (ticks.startsWith(open.ticks) && language === "") {
      if (open.words !== null) {
        const { indent: margin, start } = open;
        const text = lines
          .slice(start, index)
          .map((code) => (code.startsWith(margin) ? code.slice(margin.length) : code.trimStart()));
        addOfPage({ file, line: start + 1, text }, open.words, snippetsOfPage === 0);
        snippetsOfPage += 1;
      }
      open = null;
    }
  }
}

function readElements(): void {
  const json = fs.readFileSync(ELEMENTS_JSON, "utf8");
  const texts = JSON.parse(json) as Record<string, string>;
  for (const [name, code] of Object.entries(texts)) {
    if (!name.endsWith("_dotnet")) continue;
    const line = json.slice(0, json.indexOf(`"${name}"`)).split("\n").length;
    newProgram({ file: ELEMENTS_JSON, line, text: code.split("\n") }, false);
  }
}

function withPlace(lines: readonly Lines[]): string[] {
  return lines.flatMap(({ file, line, text }) => [
    `#line ${line} "${path.resolve(file)}"`,
    ...text,
    "#line default",
  ]);
}

function codeOf(program: Program, index: number): string {
  const code = program.body.flatMap(({ text }) => text).join("\n");
  const needsClient =
    /\bpermit\b/.test(code) && !OWN_CLIENT.test(code) && !CLIENT_PARAMETER.test(code);
  const usings = new Set([...(program.web ? WEB_USINGS : []), ...program.usings]);
  return [
    `namespace Snippet${index + 1}`,
    "{",
    ...usings,
    "internal sealed class Program",
    "{",
    `internal static async Task Run(string[] args${needsClient ? ", PermitSDK.Permit permit" : ""})`,
    "{",
    ...withPlace(program.body),
    "}",
    "}",
    ...withPlace(program.types),
    "}",
  ].join("\n");
}

for (const file of filesIn("docs", /\.mdx?$/)) readPage(file);
for (const file of filesIn("src/sdks", /\.cs$/)) {
  newProgram({ file, line: 1, text: fs.readFileSync(file, "utf8").split("\n") }, false);
}
readElements();

if (problems.length > 0) {
  console.error(`C# snippets that cannot be checked:\n${problems.join("\n")}`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, `${programs.map(codeOf).join("\n")}\n`);
console.log(`dotnet-snippets: ${programs.length} programs to compile, ${oldSnippets} of version 1`);
