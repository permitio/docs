key = 'john@permit.io'
resource = 'document:document-1'
permissions = permit.bulk_check(
  [
    # Checking for relationship to the particular document
    { user: key, action: 'edit', resource: resource },
    # Checking for the user's tier by user attributes
    { user: { key: key, attributes: { tier: 'premium' } }, action: 'edit', resource: resource }
  ]
)
permitted = permissions[0] || permissions[1]
