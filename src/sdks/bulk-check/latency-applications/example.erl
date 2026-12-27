User = ~"john@permit.io".
{ok, Permitted} = permitio:bulk_check(Permit, [
    #{user => User, action => ~"create", resource => ~"document"},
    #{user => User, action => ~"edit", resource => ~"profile"}
]).
