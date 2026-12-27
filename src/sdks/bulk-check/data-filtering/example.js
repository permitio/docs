const user = "john@permit.io";
const documentIds = ["document-1", "document-2", "document-3"];
const decisions = await permit.bulkCheck(
  documentIds.map((id) => ({ user, action: "read", resource: { type: "document", key: id } })),
);
const permittedIds = documentIds.filter((_, index) => decisions[index]);
