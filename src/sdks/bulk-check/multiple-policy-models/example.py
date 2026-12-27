key, tier = "john@permit.io", "premium"
resource = "document:document-1"
permissions = await permit.bulk_check(
    [
        # Checking for relationship to the particular document
        {"user": key, "action": "edit", "resource": resource},
        # Checking for the user's tier by user attributes
        {
            "user": {"key": key, "attributes": {"tier": tier}},
            "action": "edit",
            "resource": resource,
        },
    ]
)
permitted = permissions[0] or permissions[1]
