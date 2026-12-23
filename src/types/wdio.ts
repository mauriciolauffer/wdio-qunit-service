declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace WebdriverIO {
    interface Browser {
      /**
       * Wait for QUnit to finish in the current page and return its results.
       * Added by the service; also registers the WDIO describe/it blocks mapped from them.
       */
      getQUnitResults: () => Promise<WdioQunitService.SuiteReport[]>;
    }
  }

  interface Window {
    QUnit: QUnit | null;
    /** Reporter injected by the service into every page that loads QUnit */
    _wdioQunitService: WdioQunitService.Reporter;
  }

  interface QUnit {
    on(eventName: "runEnd", callback: (details: WdioQunitService.RunEndDetails) => void): void;
    on(eventName: "testEnd", callback: (details: WdioQunitService.TestEndDetails) => void): void;
  }
}

// eslint-disable-next-line
declare namespace WdioQunitService {
  interface Reporter {
    collect: {
      tests: CollectedTest[];
    };
    suiteReport: SuiteReport;
    results: SuiteReport[];
  }

  interface SuiteReport {
    suiteId: string;
    completed: boolean;
    success: boolean;
    runtime: number;
    name: string;
    tests: TestReport[];
    childSuites: ChildSuite[];
    aborted?: string;
  }

  interface ChildSuite {
    name: string;
    success: boolean;
    runtime: number;
    tests: TestReport[];
    childSuites: ChildSuite[];
  }

  interface TestReport {
    testId: string;
    suiteName: string;
    name: string;
    success: boolean;
    skipped: boolean;
    runtime: number;
    assertions: AssertionReport[];
  }

  interface AssertionReport {
    message: string;
    success: boolean;
    todo: boolean;
    actual: unknown;
    expected: unknown;
    source: string;
    negative: boolean;
  }

  interface AssertionDone extends QUnit.LogDetails {
    testId: string;
    todo: boolean;
    negative: boolean;
  }

  interface CollectedTest {
    fullName: string[];
    assertions: AssertionDone[];
  }

  type RunEndStatus = "passed" | "failed";
  type TestStatus = RunEndStatus | "skipped" | "todo";

  interface RunEndDetails {
    status: RunEndStatus;
    runtime: number;
    name?: string;
    fullName: string[];
    tests: RunEndTestDetails[];
    childSuites: RunEndChildSuiteDetails[];
    testCounts: RunEndTestCounts;
  }

  interface RunEndTestCounts {
    passed: number;
    failed: number;
    skipped: number;
    todo: number;
    total: number;
  }

  type RunEndChildSuiteDetails = RunEndDetails & { name: string };

  interface RunEndTestDetails extends Omit<
    RunEndDetails,
    "tests" | "childSuites" | "testCounts" | "status"
  > {
    name: string;
    status: TestStatus;
    suiteName: string;
    errors: RunEndAssertionDetails[];
    assertions: RunEndAssertionDetails[];
  }

  interface RunEndAssertionDetails {
    passed?: boolean;
    message?: string;
    todo?: boolean;
    stack?: string;
    actual?: unknown;
    expected?: unknown;
  }

  type TestEndDetails = Pick<RunEndTestDetails, "fullName" | "assertions">;

  type ServiceOption =
    | WebdriverIO.ServiceOption
    | {
        paths?: string[];
      };

  type SharedContext = {
    qunitHtmlFiles: string[];
  };
}

export default WdioQunitService;
