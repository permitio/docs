import io.permit.client.CheckRequest;
import io.permit.client.Resource;
import io.permit.client.User;
import java.util.List;

User user = User.of("john@permit.io");
Resource document = Resource.of("document", "document-1");
List<Boolean> permissions = permit.bulkCheck(List.of(
    // Checking for relationship to the particular document
    CheckRequest.of(user, "edit", document),
    // Checking for the user's tier by user attributes
    CheckRequest.of(user.withAttribute("tier", "premium"), "edit", document)));
boolean permitted = permissions.get(0) || permissions.get(1);
