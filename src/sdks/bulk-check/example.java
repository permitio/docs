import io.permit.client.CheckRequest;
import io.permit.client.Permit;
import io.permit.client.Resource;
import io.permit.client.User;
import java.util.List;

Permit permit = Permit.builder()
    .apiKey("<YOUR_API_KEY>")
    .pdpUrl("http://localhost:7766")
    .build();

User anna = User.of("anna@smith.com");
User john = User.of("john@walker.com");
User jane = User.of("jane@jarvis.com");

List<Boolean> decisions = permit.bulkCheck(List.of(
    CheckRequest.of(anna, "read", Resource.of("contract")),
    CheckRequest.of(anna, "create", Resource.of("document")),
    CheckRequest.of(john, "sign", Resource.of("contract")),
    CheckRequest.of(jane, "authorize", Resource.of("invoice"))));
// decisions.get(i) is the decision of the check at index i
System.out.println(decisions);
