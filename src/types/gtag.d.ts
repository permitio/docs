// gtag.js, which @docusaurus/plugin-google-gtag loads on every page. A blocker can stop it
// loading, so it may be absent.
interface Window {
  gtag?: (command: "event", eventName: string, params: Readonly<Record<string, string>>) => void;
}
