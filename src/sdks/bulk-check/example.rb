require 'permit-sdk'

permit = Permit::Client.new(api_key: '<YOUR_API_KEY>', pdp_url: 'http://localhost:7766')

decisions = permit.bulk_check(
  [
    { user: 'anna@smith.com', action: 'read', resource: 'contract' },
    { user: 'anna@smith.com', action: 'create', resource: 'document' },
    { user: 'john@walker.com', action: 'sign', resource: 'contract' },
    { user: 'jane@jarvis.com', action: 'authorize', resource: 'invoice' }
  ]
)
# decisions[i] is the decision of the check at index i
puts decisions.join(', ')
