// @docusaurus/module-type-aliases declares every `@theme-original/*` module untyped. The
// wrapped components (src/theme/TOC, src/theme/MDXComponents) import the original under the
// types of its `@theme/*` module instead.
declare module "@theme-original/TOC" {
  export { default } from "@theme/TOC";
}

declare module "@theme-original/MDXComponents" {
  export { default } from "@theme/MDXComponents";
}
