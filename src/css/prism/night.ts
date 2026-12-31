// Prism theme for code blocks, from the www.permit.io code panel. Code is graphite in both colour
// modes, so there is one theme. Orange here is syntax, not a state.
//
// WCAG 2.x contrast, text on      code bg #161522   highlighted line (violet at 24%) #342353
//   plain        #e6e4ea              14.30              11.02
//   comment      #9a98a6               6.37               4.91
//   keyword      #c9a5fb               8.81               6.79
//   string       #ffc58f              11.71               9.02
//   number       #8fdcbc              11.28               8.69
//   function     #f3f1ed              15.99              12.32
//
// Comments are not italic: IBM Plex Mono is self-hosted without an italic face
// (see src/css/base/_fonts.scss), so an italic style would be synthesised.

import type { PrismTheme } from "prism-react-renderer";

const nightTheme: PrismTheme = {
  plain: {
    color: "#e6e4ea",
    backgroundColor: "var(--pm-code-bg)",
  },
  styles: [
    {
      types: ["comment", "prolog", "doctype", "cdata"],
      style: { color: "#9a98a6" },
    },
    {
      types: ["punctuation", "operator", "entity", "url"],
      style: { color: "#c3c1c9" },
    },
    {
      types: ["atrule", "keyword", "selector", "tag", "important"],
      style: { color: "#c9a5fb" },
    },
    {
      types: ["string", "char", "attr-value", "regex", "inserted"],
      style: { color: "#ffc58f" },
    },
    {
      types: ["number", "boolean", "constant", "symbol", "builtin", "deleted"],
      style: { color: "#8fdcbc" },
    },
    {
      types: ["function", "class-name"],
      style: { color: "#f3f1ed" },
    },
    {
      types: ["important", "bold"],
      style: { fontWeight: "500" },
    },
  ],
};

export default nightTheme;
