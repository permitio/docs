const std::vector<std::string> document_ids = {"document-1", "document-2", "document-3"};
const std::vector<std::string> permitted_ids =
    client.filter_objects("john@permit.io", "read", document_ids, [](const std::string& id) {
      return permit::Resource("document", id);
    });
