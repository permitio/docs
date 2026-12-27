import { useEffect, useState, type ReactNode } from "react";
import ThemeCodeBlock from "@theme/CodeBlock";
import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

// Every file under src/sdks, as raw text (raw-loader). Lazy: Rspack puts each file in its
// own chunk, and a page loads only the files of the folders it shows.
const samples = import.meta.webpackContext("!raw-loader!../../sdks", {
  recursive: true,
  mode: "lazy",
});

// Folder ("/bulk-check") -> the file names in it ("example.go"), in path order. A lazy
// context lists its keys in no particular order, so they are sorted. The context also
// lists each file without its extension; those keys have no dot and are left out.
const filesTree = [...samples.keys()]
  // toSorted is ES2023, which the browserslist does not guarantee and the build does not
  // polyfill; sort() sorts the copy made above.
  // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is not polyfilled
  .sort()
  .map((key) => key.slice(1))
  .filter((path) => path.includes("."))
  .reduce<Partial<Record<string, string[]>>>((acc, path) => {
    const arr = path.split("/");
    const file = arr.pop() ?? "";
    const folder = arr.join("/");
    acc[folder] = [...(acc[folder] ?? []), file];
    return acc;
  }, {});

// File-extension -> Prism language id. Most extensions already match a
// Prism/Docusaurus language id (or a recognized alias) directly. Prism has no
// alias for `erl`.
const PRISM_LANGUAGE_OVERRIDES: Readonly<Record<string, string>> = {
  erl: "erlang",
};

// File extension -> tab label.
const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  js: "Node.js",
  ts: "TypeScript",
  py: "Python",
  java: "Java",
  cpp: "C++",
  go: "Go",
  cs: ".NET",
  rb: "Ruby",
  php: "PHP",
  kt: "Kotlin",
  erl: "Erlang",
  rs: "Rust",
  bash: "cURL",
};

// The order of the tabs: cURL, then the SDKs as the feature table of /sdk/sdks-overview
// lists them. Every other extension comes after these, in path order.
const TAB_ORDER: readonly string[] = [
  "bash",
  "js",
  "go",
  "cs",
  "java",
  "py",
  "rb",
  "php",
  "erl",
  "cpp",
];

interface SampleFile {
  readonly name: string;
  readonly content: string;
}

const extensionOf = (fileName: string): string => fileName.split(".").pop() ?? "";

const tabPosition = (fileName: string): number => {
  const position = TAB_ORDER.indexOf(extensionOf(fileName));
  return position === -1 ? TAB_ORDER.length : position;
};

function CodeTabItem({ file }: { readonly file: SampleFile }): ReactNode {
  const language = extensionOf(file.name);
  const prismLanguage = PRISM_LANGUAGE_OVERRIDES[language] || language;

  return (
    <ThemeCodeBlock language={prismLanguage} showLineNumbers>
      {file.content}
    </ThemeCodeBlock>
  );
}

interface Props {
  /** Folder under src/sdks, for example "/bulk-check". */
  readonly folderPath: string;
}

/** Renders one tab per example file in a folder under src/sdks. */
function CodeBlock({ folderPath }: Props): ReactNode {
  const [filteredFiles, setFilteredFiles] = useState<readonly SampleFile[]>([]);

  useEffect(() => {
    const names = filesTree[folderPath];
    if (!names) {
      console.error(`CodeBlock: src/sdks has no folder "${folderPath}".`);
      return;
    }
    const fetchFiles = async (): Promise<void> => {
      const files = await Promise.all(
        names.map(async (name) => {
          const sample = await samples(`.${folderPath}/${name}`);
          return { name, content: sample.default };
        }),
      );
      // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is not polyfilled
      setFilteredFiles(files.sort((a, b) => tabPosition(a.name) - tabPosition(b.name)));
    };
    void fetchFiles();
  }, [folderPath]);

  const [firstFile] = filteredFiles;
  if (!firstFile) {
    return <div>No files found in the specified folder path.</div>;
  }

  return (
    // Tab bar styling: .pm-code-tabs in src/css/components/_code.scss.
    <Tabs
      className="pm-code-tabs"
      groupId="code-snippets"
      defaultValue={firstFile.name}
      values={filteredFiles.map((file) => {
        const fileExtension = extensionOf(file.name);
        const language = LANGUAGE_NAMES[fileExtension] || fileExtension.toUpperCase();
        return {
          label: language,
          value: file.name,
          attributes: { className: "pm-code-tabs__item" },
        };
      })}
    >
      {filteredFiles.map((file) => (
        <TabItem key={file.name} value={file.name}>
          <CodeTabItem file={file} />
        </TabItem>
      ))}
    </Tabs>
  );
}

export default CodeBlock;
