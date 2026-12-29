use Permit\CheckRequest;
use Permit\Permit;

$permit = new Permit(apiKey: '<YOUR_API_KEY>', pdpUrl: 'http://localhost:7766');

$decisions = $permit->bulkCheck([
    new CheckRequest('anna@smith.com', 'read', 'contract'),
    new CheckRequest('anna@smith.com', 'create', 'document'),
    new CheckRequest('john@walker.com', 'sign', 'contract'),
    new CheckRequest('jane@jarvis.com', 'authorize', 'invoice'),
]);
// $decisions[$i] is the decision of the check at index $i
echo json_encode($decisions), "\n";
