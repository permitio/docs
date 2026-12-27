import io.permit.client.Resource;
import io.permit.client.User;
import java.util.List;

List<String> documentIds = List.of("document-1", "document-2", "document-3");
List<String> permittedIds = permit.filterObjects(
    User.of("john@permit.io"),
    "read",
    documentIds,
    id -> Resource.of("document", id));
