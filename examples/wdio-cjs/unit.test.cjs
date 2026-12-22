const { browser } = require("@wdio/globals"); // eslint-disable-line @typescript-eslint/no-require-imports

const { injectQunit } = require("../fixtures/inject-qunit.js"); // eslint-disable-line @typescript-eslint/no-require-imports

describe("QUnit test page", function () {
  beforeEach(async () => {
    await injectQunit();
  });

  it("should pass QUnit tests - REMOTE", async function () {
    await browser.url(
      "https://ui5.sap.com/1.120/test-resources/sap/m/demokit/cart/webapp/test/unit/unitTests.qunit.html",
    );
    await browser.getQUnitResults();
  });
});
