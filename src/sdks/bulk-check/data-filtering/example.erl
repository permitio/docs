DocumentIds = [~"document-1", ~"document-2", ~"document-3"].
{ok, PermittedIds} = permitio:filter_objects(
    Permit,
    ~"john@permit.io",
    ~"read",
    DocumentIds,
    #{resource => fun(Id) -> #{type => ~"document", key => Id} end}
).
