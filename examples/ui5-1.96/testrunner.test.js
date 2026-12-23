import { injectQunit } from "../fixtures/inject-qunit.js";

// TODO: the TestRunner runs test pages that use the UI5 test starter (sap/ui/test/starter/runTest.js),
// which bundles its own QUnit 2.3.2 and bypasses the injected QUnit v3
describe.skip("QUnit TestRunner page", function () {
  before(async () => {
    await injectQunit();
  });

  after(async () => {
    await browser.mockRestoreAll();
  });

  it("should pass UI5 QUnit TestRunner - REMOTE - UI5 v1.96", async function () {
    await browser.url(
      "https://ui5.sap.com/1.96.48/test-resources/sap/ui/qunit/testrunner.html?testpage=/test-resources/sap/m/demokit/tutorial/testing/14/webapp/test/testsuite.qunit.html&autostart=true",
    );
    await browser.getQUnitResults();
  });
});
