// The types of @docusaurus/theme-mermaid 3.10.2 import "mermaid/mermaidAPI", a path Mermaid 11 does
// not export. This names the two types they use, so that its client module can be imported.
declare module "mermaid/mermaidAPI" {
  namespace mermaidAPI {
    type Theme = string;
    type Config = Record<string, unknown>;
  }
  export default mermaidAPI;
}
