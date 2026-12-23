import { injectQunit } from "../fixtures/inject-qunit.js";

describe.skip("QUnit TestRunner page", function () {
  before(async () => {
    await injectQunit();
  });

  after(async () => {
    await browser.mockRestoreAll();
  });

  it("should pass UI5 QUnit TestRunner - REMOTE - UI5 v1.120", async function () {
    await browser.url(
      "https://ui5.sap.com/1.120.45/test-resources/sap/ui/qunit/testrunner.html?testpage=/test-resources/sap/m/demokit/tutorial/testing/14/webapp/test/testsuite.qunit.html&autostart=true",
    );
    await browser.getQUnitResults();
  });
});
