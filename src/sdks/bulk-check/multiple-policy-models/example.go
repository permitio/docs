userKey, tier := "john@permit.io", "premium"
document := permit.Resource{Type: "document", Key: "document-1"}
permissions, err := client.BulkCheck(ctx, []permit.CheckRequest{
	// Checking for relationship to the particular document
	{User: permit.User{Key: userKey}, Action: "edit", Resource: document},
	// Checking for the user's tier by user attributes
	{
		User:     permit.User{Key: userKey, Attributes: map[string]any{"tier": tier}},
		Action:   "edit",
		Resource: document,
	},
})
if err != nil {
	return err
}
permitted := permissions[0] || permissions[1]
