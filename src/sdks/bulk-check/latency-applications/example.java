import io.permit.client.CheckRequest;
import io.permit.client.Resource;
import io.permit.client.User;
import java.util.List;

User user = User.of("john@permit.io");
List<Boolean> permitted = permit.bulkCheck(List.of(
    CheckRequest.of(user, "create", Resource.of("document")),
    CheckRequest.of(user, "edit", Resource.of("profile"))));
