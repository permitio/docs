const permit::Resource document("document", "document-1");
permit::User user_with_tier("john@permit.io");
user_with_tier.attributes = {{"tier", "premium"}};

std::vector<permit::CheckRequest> checks;
// Checking for relationship to the particular document
checks.emplace_back("john@permit.io", "edit", document);
// Checking for the user's tier by user attributes
checks.emplace_back(user_with_tier, "edit", document);

const std::vector<permit::Decision> permissions = client.bulk_check(checks);
const bool permitted = permissions[0].allowed || permissions[1].allowed;
