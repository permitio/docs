const permit::User user("john@permit.io");
std::vector<permit::CheckRequest> checks;
checks.emplace_back(user, "create", "document");
checks.emplace_back(user, "edit", "profile");

const std::vector<permit::Decision> permitted = client.bulk_check(checks);
