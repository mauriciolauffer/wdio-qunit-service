export const config = {
  specs: [""],
  capabilities: [
    {
      browserName: "chrome",
      browserVersion: "stable",
      "goog:chromeOptions": {
        args: ["headless", "disable-gpu", "window-size=1920,1080", "no-sandbox"],
      },
    },
  ],

  logLevel: "warn",
  framework: "mocha",
  reporters: ["spec"],
  waitforTimeout: 120000, // 2 minutes
  baseUrl: "http://localhost:4567",

  services: [
    [
      "qunit",
      {
        paths: [
          "examples/qunit-v2.24/qunit-all.html",
          "examples/qunit-v3.0/qunit-all.html",
          "examples/qunit-preconfiguration/qunit-flat-config.html",
          "examples/qunit-preconfiguration/qunit-object-config.html",
          "examples/qunit-iframes/qunit-iframes.html",
        ],
      },
    ],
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
};
