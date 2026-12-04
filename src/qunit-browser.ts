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
        if (newValue !== value) {
          value = newValue;
          const hasVersion = typeof value?.version === "string";
          const hasLogApi = typeof value?.log === "function";
          const hasEventApi = typeof value?.on === "function";
          if (hasVersion && hasLogApi && hasEventApi) {
            if (!isCompatibleQUnitVersion(value?.version) || !hasLogApi || !hasEventApi) {
              emit("ERROR");
              return;
            }
            createQunitReport();
            emit(`${window.location.origin}${window.location.pathname}`);
          } else {
            emit("ERROR");
          }
        }
      },
    });
  }

  /**
   * Create a new custom QUnit Reporter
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
        suiteId: window.crypto.randomUUID(),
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

  function isCompatibleQUnitVersion(version: string): boolean {
    const semanticVersion = version?.split(".");
    if (Array.isArray(semanticVersion)) {
      return false;
    }
    const major = Number(semanticVersion[1]);
    const minor = Number(semanticVersion[2]);
    return major > 2 || (major === 2 && minor >= 24);
  }

  /**
   * Set QUnit callback events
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
        window._wdioQunitService.suiteReport.tests = [];
        window._wdioQunitService.suiteReport.childSuites = [];
        if (!Array.isArray(runEnd.tests) || !Array.isArray(runEnd.childSuites)) {
          throw new Error("QUnit runEnd did not provide the test suite structure.");
        }
        buildRunEndSuites(runEnd);
        setSuiteReport(runEnd);
      } catch (err) {
        const details = err instanceof Error ? (err.stack ?? err.message) : String(err);
        window._wdioQunitService.suiteReport.aborted =
          "An error occurred while mapping the QUnit results; the process was aborted. Caused by: " +
          details;
        // In case of error, set Suite Report in the next tick to ensure the error is processed by QUnit
        setTimeout(() => {
          setSuiteReport(runEnd);
        }, 10);
        throw err;
      } finally {
        window._wdioQunitService.collect.tests.length = 0;
        pendingAssertions.length = 0;
      }
    });
  }

  /**
   * Set QUnit Suite Report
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
          actual: assertion.result ? true : assertion.actual,
          expected: assertion.result ? true : assertion.expected,
          negative: !!assertion.negative,
        };
      });
    }
  }

  /**
   * Set QUnit Reporter at window parent in case of tests running in iframe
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
