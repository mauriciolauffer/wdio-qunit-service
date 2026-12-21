import type WdioQunitService from "./types/wdio.js";
import logger from "@wdio/logger";

const log = logger("wdio-qunit-service");

const UNNAMED_SUITE = "...";

/**
 * Generate test cases from QUnit results
 */
export function generateTestCases(qunitResults: WdioQunitService.SuiteReport) {
  log.debug("Generating test cases...");
  convertQunitModules(qunitResults.childSuites);
  if (qunitResults.tests.length > 0) {
    describe(UNNAMED_SUITE, function mappingQunitTestsWithoutModule() {
      convertQunitTests(qunitResults.tests);
    });
  }
  if (qunitResults.aborted) {
    describe(`Execution Aborted`, function mappingExecutionAborted() {
      it("global failure", async function mappingExecutionAbortedFailure() {
        await expect(qunitResults.aborted).toBeUndefined();
      });
    });
  }
  describe(`Injected WDIO QUnit Reporter`, function mappingQunitReporter() {
    it(qunitResults.name, async function mappingQunitReporterSuccess() {
      await expect(qunitResults.success).toEqual(true);
    });
  });
}

/**
 * Convert QUnit Modules into 'describe' blocks
 */
function convertQunitModules(qunitModules: WdioQunitService.ChildSuite[]): void {
  for (const qunitChildSuite of qunitModules) {
    log.debug(`Creating "describe" ${qunitChildSuite.name}`);
    describe(qunitChildSuite.name || UNNAMED_SUITE, function mappingQunitModules() {
      convertQunitTests(qunitChildSuite.tests);
      convertQunitModules(qunitChildSuite.childSuites);
    });
  }
}

/**
 * Convert QUnit Tests into 'it' blocks
 */
function convertQunitTests(qunitTests: WdioQunitService.TestReport[]): void {
  for (const qunitTest of qunitTests) {
    log.debug(`Creating "it" ${qunitTest.name}`);
    if (qunitTest.skipped) {
      it.skip(qunitTest.name, function mappingQunitTestsSkipped() {
        log.debug(`Skipping ${qunitTest.name}`);
      });
    } else {
      it(qunitTest.name, function mappingQunitTests() {
        for (const qunitAssertion of qunitTest.assertions) {
          if (!qunitAssertion.success) {
            expectFailedAssertion(qunitTest, qunitAssertion);
          }
          // Catch-all: guarantees the test fails even if the comparison above passes (e.g. custom QUnit assertions)
          expect(qunitAssertion.success).toEqual(true);
        }
      });
    }
  }
}

/**
 * Log the failed QUnit assertion details and surface the actual vs expected diff to WDIO
 */
function expectFailedAssertion(
  qunitTest: WdioQunitService.TestReport,
  qunitAssertion: WdioQunitService.AssertionReport,
) {
  log.error(`QUnit Test: ${qunitTest.suiteName}.${qunitTest.name}`);
  log.error(`Expected: ${qunitAssertion.expected}`);
  log.error(`Received: ${qunitAssertion.actual}`);
  log.error(`Message: ${qunitAssertion.message}`);
  log.error(`Source: ${qunitAssertion.source}`);
  if (qunitAssertion.negative) {
    expect(qunitAssertion.actual).not.toEqual(qunitAssertion.expected);
  } else {
    expect(qunitAssertion.actual).toEqual(qunitAssertion.expected);
  }
}
