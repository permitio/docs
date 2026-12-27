use Permit\CheckRequest;

$user = 'john@permit.io';
$permitted = $permit->bulkCheck([
    new CheckRequest($user, 'create', 'document'),
    new CheckRequest($user, 'edit', 'profile'),
]);
