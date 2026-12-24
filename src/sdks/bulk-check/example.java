import io.permit.client.CheckRequest;
import io.permit.client.Permit;
import io.permit.client.Resource;
import io.permit.client.User;
import java.util.List;

// reads the API key from the PERMIT_API_KEY environment variable
Permit permit = Permit.builder()
    .pdpUrl("http://localhost:7766")
    .build();

User user = User.of("john@example.com");
Resource document = Resource.of("document").inTenant("default");

List<Boolean> results = permit.bulkCheck(List.of(
    CheckRequest.of(user, "read", document),
    CheckRequest.of(user, "create", document)));

System.out.println(results);
