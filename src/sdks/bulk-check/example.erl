{ok, Permit} = permitio:start_link(#{
    api_key => ~"<YOUR_API_KEY>",
    pdp_url => ~"http://localhost:7766"
}).

{ok, Decisions} = permitio:bulk_check(Permit, [
    #{user => ~"anna@smith.com", action => ~"read", resource => ~"contract"},
    #{user => ~"anna@smith.com", action => ~"create", resource => ~"document"},
    #{user => ~"john@walker.com", action => ~"sign", resource => ~"contract"},
    #{user => ~"jane@jarvis.com", action => ~"authorize", resource => ~"invoice"}
]).
%% The decisions are in the order of the checks
io:format("~p~n", [Decisions]).
