using PermitSDK;

using var permit = Permit.FromEnvironment();

var decisions = await permit.BulkCheckAsync(
    [
        new CheckRequest("anna@smith.com", "read", "contract"),
        new CheckRequest("anna@smith.com", "create", "document"),
        new CheckRequest("john@walker.com", "sign", "contract"),
        new CheckRequest("jane@jarvis.com", "authorize", "invoice"),
    ]
);
// decisions[i] is the decision of the check at index i
Console.WriteLine(string.Join(", ", decisions));
