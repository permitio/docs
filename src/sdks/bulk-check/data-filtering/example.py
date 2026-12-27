document_ids = ["document-1", "document-2", "document-3"]
permitted = await permit.filter_objects(
    user="john@permit.io",
    action="read",
    context={},
    resources=[{"type": "document", "key": id} for id in document_ids],
)
permitted_ids = [document["key"] for document in permitted]
