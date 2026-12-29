#include <iostream>
#include <vector>

#include <permit/permit.h>

int main() {
  permit::ClientOptions options;
  options.api_key = "<YOUR_API_KEY>";
  options.pdp_url = "http://localhost:7766";
  const permit::Client client(options);

  std::vector<permit::CheckRequest> checks;
  checks.emplace_back("anna@smith.com", "read", "contract");
  checks.emplace_back("anna@smith.com", "create", "document");
  checks.emplace_back("john@walker.com", "sign", "contract");
  checks.emplace_back("jane@jarvis.com", "authorize", "invoice");

  // The decisions are in the order of the checks
  for (const permit::Decision& decision : client.bulk_check(checks)) {
    std::cout << (decision.allowed ? "true" : "false") << '\n';
  }
}
