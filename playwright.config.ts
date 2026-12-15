import { defineConfig, devices } from "@playwright/test";

// Local key-page visual baseline (tests/visual/key-pages.spec.mts): 14 pages x
// 2 viewports x 2 themes. Not run in CI; run it with `pnpm run test:visual`.
export default defineConfig({
  webServer: {
    port: 3000,
    command: "pnpm run serve",
    reuseExistingServer: true,
  },
  projects: [
    {
      name: "visual-baseline",
      testDir: "tests/visual",
      use: {
        ...devices["Desktop Chrome"],
      },
    },
  ],
});
