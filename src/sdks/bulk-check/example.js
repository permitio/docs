import { Permit } from "permitio";

const permit = new Permit({
  token: "<YOUR_API_KEY>",
  pdp: "http://localhost:7766",
});

const decisions = await permit.bulkCheck([
  { user: "anna@smith.com", action: "read", resource: "contract" },
  { user: "anna@smith.com", action: "create", resource: "document" },
  { user: "john@walker.com", action: "sign", resource: "contract" },
  { user: "jane@jarvis.com", action: "authorize", resource: "invoice" },
]);
// decisions[i] is the decision of the check at index i
console.log(decisions);
