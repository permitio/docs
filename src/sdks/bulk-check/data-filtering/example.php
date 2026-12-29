use Permit\CheckResource;

$documentIds = ['document-1', 'document-2', 'document-3'];
$permittedIds = $permit->filterObjects(
    'john@permit.io',
    'read',
    $documentIds,
    static fn(string $id): CheckResource => new CheckResource('document', $id),
);
