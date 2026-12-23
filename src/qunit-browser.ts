import type WdioQunitService from "./types/wdio.js";

/**
 * Called by WDIO browser.addInitScript to inject custom QUnit Reporter
 */
export function injectQUnitReport(emit: (result: string) => void) {
  if (!window._wdioQunitService) {
    let value: QUnit | null = null;
    Object.defineProperty(window, "QUnit", {
      configurable: true,
      enumerable: true,
      get() {
        return value;
      },
      set(newValue: QUnit) {
        if (newValue === value) {
          return;
        }
        value = newValue;
        if (!isSupportedQUnit(value)) {
          // Same "ERROR:" prefix the service parses; can't be shared as this function runs in the browser
          emit(`ERROR:${value?.version ?? "unknown"}`);
          return;
        }
        createQunitReport();
        emit(`${window.location.origin}${window.location.pathname}`);
      },
    });
  }

  /**
   * Create the custom reporter (exposed as window._wdioQunitService) and hook it into QUnit
   */
  function createQunitReport() {
    const qunit = window.QUnit;
    if (!qunit) {
      return;
    }

    const wdioQunitService: WdioQunitService.Reporter = {
      collect: {
        tests: [],
      },
      suiteReport: {
        suiteId: `wdio${Date.now()}`,
        completed: false,
        success: false,
        runtime: 0,
        name: "",
        tests: [],
        childSuites: [],
      },
      results: [],
    };
    wdioQunitService.results = [wdioQunitService.suiteReport];
    window._wdioQunitService = wdioQunitService;

    setQunitReportParentWindow();
    setQUnitCallbackEvents(qunit);
  }

  /**
   * QUnit must expose `version`, `log` and `on`, and be 2.24.0 or newer
   */
  function isSupportedQUnit(qunit: QUnit | null): boolean {
    return (
      typeof qunit?.version === "string" &&
      typeof qunit.log === "function" &&
      typeof qunit.on === "function" &&
      isCompatibleQUnitVersion(qunit.version)
    );
  }

  /**
   * The minimum supported version is QUnit 2.24.0 (see README)
   */
  function isCompatibleQUnitVersion(version: string): boolean {
    const [major, minor] = version.split(".").map(Number);
    return major > 2 || (major === 2 && minor >= 24);
  }

  /**
   * Subscribe to QUnit events: `log` queues assertions, `testEnd` attaches them to their test, `runEnd` builds the final report
   */
  function setQUnitCallbackEvents(qunit: QUnit) {
    const pendingAssertions: WdioQunitService.AssertionDone[] = [];
    qunit.log((data) => {
      pendingAssertions.push({ ...(data as WdioQunitService.AssertionDone) });
    });
    qunit.on("testEnd", (testEnd) => {
      window._wdioQunitService.collect.tests.push({
        fullName: [...testEnd.fullName],
        assertions: pendingAssertions.splice(0, testEnd.assertions.length),
      });
    });
    qunit.on("runEnd", (runEnd) => {
      try {
        buildReportFromRunEnd(runEnd);
        setSuiteReport(runEnd);
      } catch (err) {
        markReportAsAborted(err);
        setSuiteReportAfterQUnitProcessesError(runEnd);
        throw err;
      } finally {
        window._wdioQunitService.collect.tests.length = 0;
        pendingAssertions.length = 0;
      }
    });
  }

  /**
   * Reset the report and rebuild it from QUnit's runEnd suite tree
   */
  function buildReportFromRunEnd(runEnd: WdioQunitService.RunEndDetails): void {
    const suiteReport = window._wdioQunitService.suiteReport;
    suiteReport.tests = [];
    suiteReport.childSuites = [];
    if (!Array.isArray(runEnd.tests) || !Array.isArray(runEnd.childSuites)) {
      throw new Error("QUnit runEnd did not provide the test suite structure.");
    }
    buildRunEndSuites(runEnd);
  }

  /**
   * Record why the mapping failed, so the WDIO side can report it as "Execution Aborted"
   */
  function markReportAsAborted(err: unknown): void {
    const details = err instanceof Error ? (err.stack ?? err.message) : String(err);
    window._wdioQunitService.suiteReport.aborted =
      "An error occurred while mapping the QUnit results; the process was aborted. Caused by: " +
      details;
  }

  /**
   * The report is completed in the next tick to ensure the error is processed by QUnit first
   */
  function setSuiteReportAfterQUnitProcessesError(runEnd: WdioQunitService.RunEndDetails): void {
    const QUNIT_ERROR_PROCESSING_DELAY_MS = 10;
    setTimeout(() => {
      setSuiteReport(runEnd);
    }, QUNIT_ERROR_PROCESSING_DELAY_MS);
  }

  /**
   * Mark the suite report as completed, copying name, runtime and status from QUnit's runEnd details
   */
  function setSuiteReport(runEnd: WdioQunitService.RunEndDetails) {
    const suiteReport = window._wdioQunitService.suiteReport;
    suiteReport.name = window.location.href;
    suiteReport.runtime = runEnd.runtime;
    suiteReport.success = runEnd.status === "passed";
    suiteReport.completed = true;
    window._wdioQunitService.results = [suiteReport];
    setQunitReportParentWindow();
  }

  /**
   * Build the report from the complete suite tree provided by newer QUnit versions.
   */
  function buildRunEndSuites(runEnd: WdioQunitService.RunEndDetails): void {
    const collectedTestsByFullName = new Map<string, WdioQunitService.CollectedTest[]>();
    const nextCollectedTestIndexes = new Map<string, number>();
    let generatedTestId = 0;
    const suiteReport = window._wdioQunitService.suiteReport;

    for (const collectedTest of window._wdioQunitService.collect.tests) {
      const fullName = JSON.stringify(collectedTest.fullName);
      const testsWithFullName = collectedTestsByFullName.get(fullName);
      if (testsWithFullName) {
        testsWithFullName.push(collectedTest);
      } else {
        collectedTestsByFullName.set(fullName, [collectedTest]);
      }
    }

    suiteReport.tests = buildRunEndTests(runEnd.tests);
    suiteReport.childSuites = runEnd.childSuites.map(buildRunEndChildSuite);

    function buildRunEndChildSuite(
      qSuite: WdioQunitService.RunEndChildSuiteDetails,
    ): WdioQunitService.ChildSuite {
      return {
        name: qSuite.name,
        success: qSuite.status === "passed",
        runtime: qSuite.runtime,
        tests: buildRunEndTests(qSuite.tests),
        childSuites: qSuite.childSuites.map(buildRunEndChildSuite),
      };
    }

    function buildRunEndTests(
      qTests: WdioQunitService.RunEndTestDetails[],
    ): WdioQunitService.TestReport[] {
      return qTests.map((qTest) => {
        const testFullName = qTest.fullName;
        const suiteName = qTest.suiteName || testFullName.slice(0, -1).join(" > ");
        const collectedTest = findCollectedTest(testFullName);
        const skipped = qTest.status === "skipped";
        const success = qTest.status !== "failed";

        return {
          testId: "runEnd-" + generatedTestId++,
          suiteName,
          name: qTest.name,
          success,
          skipped,
          runtime: qTest.runtime,
          assertions: buildAssertions(collectedTest?.assertions),
        };
      });
    }

    function findCollectedTest(fullName: string[]): WdioQunitService.CollectedTest | undefined {
      const key = JSON.stringify(fullName);
      const testsWithFullName = collectedTestsByFullName.get(key);
      if (!testsWithFullName) {
        return undefined;
      }
      const nextIndex = nextCollectedTestIndexes.get(key) ?? 0;
      if (nextIndex >= testsWithFullName.length) {
        return undefined;
      }
      nextCollectedTestIndexes.set(key, nextIndex + 1);
      return testsWithFullName[nextIndex];
    }

    function buildAssertions(
      assertions: WdioQunitService.AssertionDone[] | undefined,
    ): WdioQunitService.AssertionReport[] {
      return (assertions ?? []).map((assertion) => {
        const success = assertion.result || assertion.todo;
        return {
          success,
          message: assertion.message,
          todo: !!assertion.todo,
          source: assertion.source,
          actual: assertion.result ? true : window.QUnit?.dump.parse(assertion.actual),
          expected: assertion.result ? true : window.QUnit?.dump.parse(assertion.expected),
          negative: !!assertion.negative,
        };
      });
    }
  }

  /**
   * Share the reporter with the parent window when tests run inside an iframe, so the top-level
   * page exposes the results of every nested QUnit run. Silently skipped for cross-origin parents.
   */
  function setQunitReportParentWindow() {
    if (window.self !== window.parent) {
      try {
        const suiteReport = window._wdioQunitService.suiteReport;
        const parentResults = window.parent?._wdioQunitService?.results;
        if (Array.isArray(parentResults)) {
          const reportIndex = parentResults.findIndex(
            (result) => result.suiteId === suiteReport.suiteId,
          );
          if (reportIndex >= 0) {
            parentResults[reportIndex] = suiteReport;
          } else {
            parentResults.push(suiteReport);
          }
        } else {
          window.parent._wdioQunitService = window._wdioQunitService;
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "SecurityError") {
          // Cross-origin parent windows cannot share the injected reporter.
          return;
        }
        throw error;
      }
    }
  }
}

/**
 * Called by WDIO browser.execute to get the custom QUnit Reporter results
 */
export function getQUnitSuiteReport(): WdioQunitService.SuiteReport[] {
  return window._wdioQunitService.results;
}
