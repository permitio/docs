async function assignRole() {
  const userId = "your_user_id";
  const roleData = {
    role: "admin",
    tenant: "default",
  };

  try {
    const result = await permit.api.users.assignRole({ user: userId, ...roleData });
    console.log("Role assigned successfully:", result);
  } catch (error) {
    console.error("Error assigning role:", error.message);
  }
}
