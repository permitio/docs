postIDs := []string{"1", "2", "3"}
allowedIDs, err := permit.FilterObjects(ctx, client, postIDs,
	func(id string) permit.CheckRequest {
		return permit.CheckRequest{
			User:     permit.User{Key: "alice@permit.io"},
			Action:   "edit",
			Resource: permit.Resource{Type: "blog_post", Key: id},
		}
	})
if err != nil {
	return err
}
