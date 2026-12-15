const permit = new Permit({
  token: "[YOUR_API_KEY]",

  // in production, you might need to change this url to fit your deployment
  pdp: "https://cloudpdp.api.permit.io",

  // By default, permit.check() throws an error if you get a timeout / network error
  // if you want it to return false instead, uncomment this:
  // throwOnError: false,
});
