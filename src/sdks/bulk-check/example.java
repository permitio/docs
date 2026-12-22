import io.permit.sdk.Permit;
import io.permit.sdk.PermitConfig;
import io.permit.sdk.enforcement.CheckQuery;
import io.permit.sdk.enforcement.Resource;
import io.permit.sdk.enforcement.User;
import java.util.Arrays;

String apiKey = System.getenv("PERMIT_API_KEY");
if (apiKey == null || apiKey.trim().isEmpty()) {
    throw new IllegalStateException("Set PERMIT_API_KEY before starting the app");
}
Permit permit = new Permit(new PermitConfig.Builder(apiKey).build());

User user = User.fromString("john@example.com");
Resource document = new Resource.Builder("document").withTenant("default").build();

boolean[] checks = permit.bulkCheck(Arrays.asList(
    new CheckQuery(user, "read", document),
    new CheckQuery(user, "create", document)
));

System.out.println(Arrays.toString(checks));
