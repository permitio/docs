const key = "john@permit.io";
const tier = "premium";
const resource = "document:document-1";
const permissions = await permit.bulkCheck([
  // Checking for relationship to the particular document
  { user: key, action: "edit", resource },
  // Checking for the user's tier by user attributes
  { user: { key, attributes: { tier } }, action: "edit", resource },
]);
const permitted = permissions[0] || permissions[1];
