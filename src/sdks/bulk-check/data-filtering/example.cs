using PermitSDK;

string[] documentIds = ["document-1", "document-2", "document-3"];
var permittedIds = await permit.FilterObjectsAsync(
    "john@permit.io",
    "read",
    documentIds,
    id => new Resource("document") { Key = id }
);
