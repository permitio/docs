// import.meta.webpackContext, which Rspack (Docusaurus Faster's bundler) replaces at build
// time with a context module: every file under a directory, loaded through the loaders
// named in the request. src/components/code-block/CodeBlock.tsx reads the samples in
// src/sdks/ through raw-loader this way. Typed here for the one mode it uses, `lazy`, where
// requiring a key returns a promise of the module.

/** A raw-loader module: the file's text as the default export. */
interface RawModule {
  readonly default: string;
}

/** A lazy context: its keys are the files' paths ("./dir/file.js"). */
interface LazyRawContext {
  (key: string): Promise<RawModule>;
  readonly keys: () => string[];
}

interface ImportMeta {
  readonly webpackContext: (
    request: string,
    options: { readonly recursive: boolean; readonly mode: "lazy" },
  ) => LazyRawContext;
}
