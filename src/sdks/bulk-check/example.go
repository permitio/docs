package main

import (
	"context"
	"fmt"
	"log"

	"github.com/permitio/permit-golang/v2"
)

func main() {
	ctx := context.Background()
	client, err := permit.New(
		permit.WithAPIKey("<YOUR_API_KEY>"),
		permit.WithPDPURL("http://localhost:7766"),
	)
	if err != nil {
		log.Fatal(err)
	}
	defer client.Close()

	decisions, err := client.BulkCheck(ctx, []permit.CheckRequest{
		{User: permit.User{Key: "anna@smith.com"}, Action: "read", Resource: permit.Resource{Type: "contract"}},
		{User: permit.User{Key: "anna@smith.com"}, Action: "create", Resource: permit.Resource{Type: "document"}},
		{User: permit.User{Key: "john@walker.com"}, Action: "sign", Resource: permit.Resource{Type: "contract"}},
		{User: permit.User{Key: "jane@jarvis.com"}, Action: "authorize", Resource: permit.Resource{Type: "invoice"}},
	})
	if err != nil {
		log.Fatal(err)
	}
	// decisions[i] is the decision of the check at index i
	fmt.Println(decisions)
}
