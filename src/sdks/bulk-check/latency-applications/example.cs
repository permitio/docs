using PermitSDK;

var user = new User("john@permit.io");
var permitted = await permit.BulkCheckAsync(
    [
        new CheckRequest(user, "create", "document"),
        new CheckRequest(user, "edit", "profile"),
    ]
);
