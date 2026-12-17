user := permit.User{Key: "john@permit.io"}
documentIDs := []string{"document-1", "document-2", "document-3"}
permittedIDs, err := permit.FilterObjects(ctx, client, documentIDs,
	func(id string) permit.CheckRequest {
		return permit.CheckRequest{
			User:     user,
			Action:   "read",
			Resource: permit.Resource{Type: "document", Key: id},
		}
	})
if err != nil {
	return err
}
