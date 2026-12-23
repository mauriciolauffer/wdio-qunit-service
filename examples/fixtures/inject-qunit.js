const QUNIT_V3_JS_URL = "https://code.jquery.com/qunit/qunit-3.0.0.js";
const QUNIT_V3_CSS_URL = "https://code.jquery.com/qunit/qunit-3.0.0.css";

// QUnit 3 times out tests after 3000ms by default (v2: never), which kills slow OPA journeys
const V2_DEFAULTS = "QUnit.config.testTimeout = 0;";

let qunitJs;
let qunitCss;

/**
 * Replace the QUnit bundled with UI5 (sap/ui/thirdparty/qunit-1.js, qunit-2.js
 * and their stylesheets) with QUnit v3, so the page loads v3 instead of its
 * unsupported version.
 */
export async function injectQunit() {
  [qunitJs, qunitCss] = await Promise.all([
    qunitJs ?? fetch(QUNIT_V3_JS_URL).then((res) => res.text()),
    qunitCss ?? fetch(QUNIT_V3_CSS_URL).then((res) => res.text()),
  ]);

  const mocks = [
    ...["qunit-1.js", "qunit-2.js"].map((file) => ({
      file,
      body: `${qunitJs}\n${V2_DEFAULTS}`,
      contentType: "application/javascript; charset=utf-8",
    })),
    ...["qunit.css", "qunit-1.css", "qunit-2.css"].map((file) => ({
      file,
      body: qunitCss,
      contentType: "text/css; charset=utf-8",
    })),
  ];

  await Promise.all(
    mocks.map(async ({ file, body, contentType }) => {
      const mock = await browser.mock(`**/sap/ui/thirdparty/${file}*`);
      mock.respond(body, { headers: { "content-type": contentType } });
    }),
  );
}
