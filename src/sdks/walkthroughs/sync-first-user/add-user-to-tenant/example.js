const user = await permit.api.tenants.addUser("marketing", {
  key: "user|123456789",
  email: "john@smith.com",
  first_name: "John",
  last_name: "Smith",
  role_assignments: [
    {
      role: "manager",
      tenant: "marketing",
    },
  ],
});
