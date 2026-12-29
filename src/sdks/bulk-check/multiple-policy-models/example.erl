Key = ~"john@permit.io".
Resource = ~"document:document-1".
{ok, [ByRelationship, ByTier]} = permitio:bulk_check(Permit, [
    %% Checking for relationship to the particular document
    #{user => Key, action => ~"edit", resource => Resource},
    %% Checking for the user's tier by user attributes
    #{
        user => #{key => Key, attributes => #{tier => ~"premium"}},
        action => ~"edit",
        resource => Resource
    }
]).
Permitted = ByRelationship orelse ByTier.
