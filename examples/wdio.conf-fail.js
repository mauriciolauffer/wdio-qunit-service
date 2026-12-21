import { cpus } from "node:os";
import { defineConfig } from "@wdio/config";
export const config = defineConfig({
  specs: ["./qunit-fail/*.test.ts"],
  exclude: [],

  capabilities: [
    {
      browserName: "chrome",
      browserVersion: "stable",
      "goog:chromeOptions": {
        args: ["headless", "disable-gpu", "window-size=1920,1080", "no-sandbox"],
      },
    },
  ],

  maxInstances: cpus().length || 4,
  logLevel: "warn",
  framework: "mocha",
  waitforTimeout: 300000, // 5 minutes

  reporters: ["spec"],

  services: [
    "qunit",
    [
      "static-server",
      {
        folders: [{ mount: "/", path: "./" }],
      },
    ],
  ],

  mochaOpts: {
    ui: "bdd",
    timeout: 600000, // 10 minutes
  },
});
