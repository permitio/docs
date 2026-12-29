use Permit\CheckRequest;
use Permit\CheckUser;

$key = 'john@permit.io';
$resource = 'document:document-1';
$permissions = $permit->bulkCheck([
    // Checking for relationship to the particular document
    new CheckRequest($key, 'edit', $resource),
    // Checking for the user's tier by user attributes
    new CheckRequest(new CheckUser($key, attributes: ['tier' => 'premium']), 'edit', $resource),
]);
$permitted = $permissions[0] || $permissions[1];
