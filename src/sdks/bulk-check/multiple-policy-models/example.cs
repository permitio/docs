using PermitSDK;

var (userKey, tier) = ("john@permit.io", "premium");
var document = new Resource("document") { Key = "document-1" };
var userWithTier = new User(userKey)
{
    Attributes = new Dictionary<string, object?> { ["tier"] = tier },
};
var permissions = await permit.BulkCheckAsync(
    [
        // Checking for relationship to the particular document
        new CheckRequest(userKey, "edit", document),
        // Checking for the user's tier by user attributes
        new CheckRequest(userWithTier, "edit", document),
    ]
);
bool permitted = permissions[0] || permissions[1];
