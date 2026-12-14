// Rspack replaces `process.env.NODE_ENV` in the site's code with the build's mode at build
// time. It matches that dot form only, so the variable is declared for dot access.
declare namespace NodeJS {
  interface ProcessEnv {
    readonly NODE_ENV?: string;
  }
}
