await permit.api.relationshipTuples.create({
  subject: "organization:permitio",
  relation: "owner",
  object: "repo:test",
  tenant: "public",
});
