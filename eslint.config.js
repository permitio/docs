const path = require("node:path");
const { defineConfig, globalIgnores, includeIgnoreFile } = require("eslint/config");
const { fixupPluginRules } = require("@eslint/compat");
const react = require("eslint-plugin-react");
const prettierRecommended = require("eslint-plugin-prettier/recommended");

module.exports = defineConfig([
  includeIgnoreFile(path.join(__dirname, ".gitignore"), { gitignoreResolution: true }),
  // src/sdks/: SDK example snippets that CodeBlock.js loads as raw text for doc pages.
  // .claude/: local Claude Code worktrees, excluded from git via .git/info/exclude,
  // which includeIgnoreFile does not read.
  globalIgnores(["src/sdks/", ".claude/"]),
  {
    files: ["**/*.{js,jsx,mjs,cjs}"],
    ...react.configs.flat.recommended,
    // eslint-plugin-react 7.37.5 still calls the context and SourceCode methods that
    // ESLint 10 removed; fixupPluginRules restores them. Drop the wrapper (and the
    // "eslint" override in package.json) once the plugin supports ESLint 10.
    plugins: { react: fixupPluginRules(react) },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.flat.recommended.rules,
      // Docusaurus compiles JSX with the automatic runtime, so files need not import React.
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      // Destructuring a prop out next to a rest element is how components drop the props
      // they must not forward.
      "no-unused-vars": ["warn", { vars: "all", args: "after-used", ignoreRestSiblings: true }],
    },
  },
  prettierRecommended,
  {
    rules: {
      "prettier/prettier": ["error", { endOfLine: "auto" }],
    },
  },
]);
