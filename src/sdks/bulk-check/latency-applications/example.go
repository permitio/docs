user := permit.User{Key: "john@permit.io"}
permitted, err := client.BulkCheck(ctx, []permit.CheckRequest{
	{User: user, Action: "create", Resource: permit.Resource{Type: "document"}},
	{User: user, Action: "edit", Resource: permit.Resource{Type: "profile"}},
})
if err != nil {
	return err
}
