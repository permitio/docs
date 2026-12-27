user = 'john@permit.io'
permitted = permit.bulk_check(
  [
    { user: user, action: 'create', resource: 'document' },
    { user: user, action: 'edit', resource: 'profile' }
  ]
)
