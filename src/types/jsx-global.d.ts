// The global JSX namespace that @types/react 18 declared and @types/react 19 dropped for
// React.JSX. The types of some dependencies still name it: react-helmet-async and
// @types/react-router-config (through @docusaurus/module-type-aliases), @types/mdx (through
// theme-classic's MDXComponents) and prism-react-renderer. This restates the members they
// use as React.JSX's, as @types/react 18 did, so their .d.ts files type-check without
// skipLibCheck.
import type { JSX as ReactJSX } from "react";

declare global {
  namespace JSX {
    type Element = ReactJSX.Element;
    type ElementClass = ReactJSX.ElementClass;
    type IntrinsicElements = ReactJSX.IntrinsicElements;
  }
}
