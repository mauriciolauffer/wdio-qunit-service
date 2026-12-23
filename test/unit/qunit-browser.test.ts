import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { getQUnitSuiteReport, injectQUnitReport } from "../../src/qunit-browser.js";
import type WdioQunitService from "../../src/types/wdio.js";

function makeSuiteReport(
  overrides?: Partial<WdioQunitService.SuiteReport>,
): WdioQunitService.SuiteReport {
  return {
    suiteId: "test-id",
    completed: true,
    success: true,
    runtime: 100,
    name: "http://localhost/test.html",
    tests: [],
    childSuites: [],
    ...overrides,
  };
}

function makeQUnit() {
  const callbacks = new Map<string, (details: never) => void>();
  const qunit = {
    version: "2.24.0",
    dump: { parse: vi.fn((value: unknown) => `dumped:${typeof value}`) },
    log: vi.fn((callback: (details: never) => void) => callbacks.set("log", callback)),
    on: vi.fn((eventName: string, callback: (details: never) => void) =>
      callbacks.set(eventName, callback),
    ),
  } as unknown as QUnit;
  return {
    qunit,
    emit(eventName: string, details: unknown) {
      callbacks.get(eventName)?.(details as never);
    },
  };
}

function setupWindow() {
  const win = {
    _wdioQunitService: undefined as unknown as WdioQunitService.Reporter,
    QUnit: undefined as QUnit | null,
    location: {
      href: "http://localhost/test.html",
      origin: "http://localhost",
      pathname: "/test.html",
    },
    self: null as unknown,
    parent: null as unknown,
  };
  win.self = win;
  win.parent = win;
  (globalThis as unknown as { window: unknown }).window = win;
  return win;
}

function assignQUnit(win: ReturnType<typeof setupWindow>, qunit: QUnit) {
  (globalThis as unknown as { QUnit: QUnit }).QUnit = qunit;
  win.QUnit = qunit;
}

describe("getQUnitSuiteReport", () => {
  beforeEach(() => {
    (globalThis as unknown as { window: unknown }).window = undefined;
  });

  it("returns the results from the injected reporter", () => {
    const report = makeSuiteReport();
    (globalThis as unknown as { window: { _wdioQunitService: WdioQunitService.Reporter } }).window =
      {
        _wdioQunitService: {
          collect: { tests: [] },
          suiteReport: report,
          results: [report],
        },
      };
    expect(getQUnitSuiteReport()).toEqual([report]);
  });
});

describe("injectQUnitReport", () => {
  let win: ReturnType<typeof setupWindow>;
  const emit = vi.fn();

  beforeEach(() => {
    emit.mockClear();
    win = setupWindow();
  });

  it("listens for testEnd, log, and runEnd", () => {
    const { qunit } = makeQUnit();
    injectQUnitReport(emit);
    assignQUnit(win, qunit);
    expect(qunit.on).toHaveBeenCalledWith("testEnd", expect.any(Function));
    expect(qunit.log).toHaveBeenCalledWith(expect.any(Function));
    expect(qunit.on).toHaveBeenCalledWith("runEnd", expect.any(Function));
    expect(emit).toHaveBeenCalledWith("http://localhost/test.html");
  });

  it.each([
    ["2.24.0", true],
    ["2.25.1", true],
    ["3.0.0", true],
    ["2.23.9", false],
    ["1.23.1", false],
  ])("QUnit %s is supported: %s", (version, supported) => {
    const { qunit } = makeQUnit();
    (qunit as { version: string }).version = version;
    injectQUnitReport(emit);
    assignQUnit(win, qunit);
    expect(emit).toHaveBeenCalledWith(
      supported ? "http://localhost/test.html" : `ERROR:${version}`,
    );
  });

  it("serializes failed assertion values with QUnit.dump.parse", () => {
    const { qunit, emit: emitQUnit } = makeQUnit();
    injectQUnitReport(emit);
    assignQUnit(win, qunit);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    emitQUnit("log", { result: false, message: "m", actual: cyclic, expected: { a: 1 } });
    emitQUnit("testEnd", { fullName: ["t"], assertions: [{ passed: false }] });
    emitQUnit("runEnd", {
      status: "failed",
      runtime: 1,
      fullName: [],
      tests: [{ name: "t", suiteName: "", fullName: ["t"], runtime: 1, status: "failed" }],
      childSuites: [],
    });
    const [assertion] = win._wdioQunitService.suiteReport.tests[0].assertions;
    expect(qunit.dump.parse).toHaveBeenCalledWith(cyclic);
    expect(assertion.actual).toBe("dumped:object");
    expect(assertion.expected).toBe("dumped:object");
  });

  it("does not initialize when QUnit has no event API", () => {
    injectQUnitReport(emit);
    assignQUnit(win, {} as QUnit);
    expect(win._wdioQunitService).toBeUndefined();
    expect(emit).toHaveBeenCalledWith("ERROR:unknown");
  });

  it("maps the runEnd suite tree and assertion details from log", () => {
    const { qunit, emit: emitQUnit } = makeQUnit();
    injectQUnitReport(emit);
    assignQUnit(win, qunit);

    emitQUnit("log", {
      result: false,
      message: "expected equal values",
      actual: "a",
      expected: "b",
      source: "test.js:1",
      todo: false,
      negative: false,
    });
    emitQUnit("testEnd", {
      fullName: ["outer", "inner", "fails"],
      assertions: [{ passed: false }],
    });
    emitQUnit("runEnd", {
      status: "failed",
      runtime: 30,
      fullName: [],
      tests: [],
      childSuites: [
        {
          name: "inner",
          fullName: ["outer", "inner"],
          tests: [
            {
              name: "fails",
              suiteName: "outer > inner",
              fullName: ["outer", "inner", "fails"],
              runtime: 12,
              status: "failed",
              errors: [],
              assertions: [{ passed: false, message: "expected equal values", todo: false }],
            },
          ],
          childSuites: [],
          testCounts: { passed: 0, failed: 1, skipped: 0, todo: 0, total: 1 },
          runtime: 12,
          status: "failed",
        },
      ],
      testCounts: { passed: 0, failed: 1, skipped: 0, todo: 0, total: 1 },
    } satisfies WdioQunitService.RunEndDetails);

    const report = win._wdioQunitService.suiteReport;
    expect(report.completed).toBe(true);
    expect(report.success).toBe(false);
    expect(report.runtime).toBe(30);
    expect(report.name).toBe("http://localhost/test.html");
    expect(report.childSuites[0]).toMatchObject({
      name: "inner",
      tests: [
        {
          name: "fails",
          suiteName: "outer > inner",
          success: false,
          assertions: [
            {
              success: false,
              message: "expected equal values",
              actual: "dumped:string",
              expected: "dumped:string",
              source: "test.js:1",
            },
          ],
        },
      ],
    });
  });

  it("preserves skipped and todo results", () => {
    const { qunit, emit: emitQUnit } = makeQUnit();
    injectQUnitReport(emit);
    assignQUnit(win, qunit);

    emitQUnit("testEnd", { fullName: ["skipped"], assertions: [] });
    emitQUnit("log", {
      result: false,
      message: "expected failure",
      actual: 1,
      expected: 2,
      source: "todo.js:1",
      todo: true,
      negative: false,
    });
    emitQUnit("testEnd", {
      fullName: ["todo"],
      assertions: [{ passed: false, todo: true }],
    });
    emitQUnit("runEnd", {
      status: "passed",
      runtime: 1,
      fullName: [],
      tests: [
        {
          name: "skipped",
          suiteName: "",
          fullName: ["skipped"],
          runtime: 0,
          status: "skipped",
          errors: [],
          assertions: [],
        },
        {
          name: "todo",
          suiteName: "",
          fullName: ["todo"],
          runtime: 1,
          status: "todo",
          errors: [],
          assertions: [{ passed: false, message: "expected failure", todo: true }],
        },
      ],
      childSuites: [],
      testCounts: { passed: 0, failed: 0, skipped: 1, todo: 1, total: 2 },
    } satisfies WdioQunitService.RunEndDetails);

    expect(win._wdioQunitService.suiteReport.tests).toMatchObject([
      { name: "skipped", success: true, skipped: true },
      { name: "todo", success: true, skipped: false, assertions: [{ todo: true }] },
    ]);
  });

  it("propagates the completed report to a parent window", () => {
    const parentReport = makeSuiteReport({ suiteId: "parent-id" });
    const parent = {
      _wdioQunitService: {
        collect: { tests: [] },
        suiteReport: parentReport,
        results: [parentReport],
      } as WdioQunitService.Reporter,
    };
    win.parent = parent;

    const { qunit, emit: emitQUnit } = makeQUnit();
    injectQUnitReport(emit);
    assignQUnit(win, qunit);
    emitQUnit("runEnd", {
      status: "passed",
      runtime: 5,
      fullName: [],
      tests: [],
      childSuites: [],
      testCounts: { passed: 0, failed: 0, skipped: 0, todo: 0, total: 0 },
    } satisfies WdioQunitService.RunEndDetails);

    expect(parent._wdioQunitService.results).toContain(win._wdioQunitService.suiteReport);
  });

  describe("setup", () => {
    it("does not redefine QUnit when the reporter is already injected", () => {
      win._wdioQunitService = {} as WdioQunitService.Reporter;
      injectQUnitReport(emit);
      expect(Object.getOwnPropertyDescriptor(win, "QUnit")?.get).toBeUndefined();
    });

    it("ignores assigning the same QUnit instance twice", () => {
      const { qunit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);
      win.QUnit = qunit;
      expect(emit).toHaveBeenCalledTimes(1);
      expect(win.QUnit).toBe(qunit);
    });

    it("reports a non-QUnit value with its version, or 'unknown' when null", () => {
      injectQUnitReport(emit);
      win.QUnit = { version: "1.0.0" } as unknown as QUnit;
      expect(emit).toHaveBeenLastCalledWith("ERROR:1.0.0");
      win.QUnit = null;
      expect(emit).toHaveBeenLastCalledWith("ERROR:unknown");
    });

    it("rejects QUnit without log or on", () => {
      injectQUnitReport(emit);
      win.QUnit = { version: "2.24.0", on: () => {} } as unknown as QUnit;
      expect(emit).toHaveBeenLastCalledWith("ERROR:2.24.0");
    });
  });

  describe("report building", () => {
    function runEndOf(tests: unknown[], extra: Record<string, unknown> = {}) {
      return {
        status: "passed",
        runtime: 1,
        fullName: [],
        tests,
        childSuites: [],
        testCounts: { passed: 0, failed: 0, skipped: 0, todo: 0, total: 0 },
        ...extra,
      };
    }

    function qTest(name: string, extra: Record<string, unknown> = {}) {
      return {
        name,
        suiteName: "",
        fullName: [name],
        runtime: 1,
        status: "passed",
        errors: [],
        assertions: [],
        ...extra,
      };
    }

    it("matches duplicate test names in order and tolerates missing collected tests", () => {
      const { qunit, emit: emitQUnit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);

      emitQUnit("log", { result: true, message: "first" });
      emitQUnit("testEnd", { fullName: ["dup"], assertions: [{ passed: true }] });
      emitQUnit("log", { result: true, message: "second" });
      emitQUnit("testEnd", { fullName: ["dup"], assertions: [{ passed: true }] });
      emitQUnit("runEnd", runEndOf([qTest("dup"), qTest("dup"), qTest("dup"), qTest("other")]));

      const tests = win._wdioQunitService.suiteReport.tests;
      expect(tests.map((t) => t.testId)).toEqual(["runEnd-0", "runEnd-1", "runEnd-2", "runEnd-3"]);
      expect(tests[0].assertions.map((a) => a.message)).toEqual(["first"]);
      expect(tests[1].assertions.map((a) => a.message)).toEqual(["second"]);
      expect(tests[2].assertions).toEqual([]);
      expect(tests[3].assertions).toEqual([]);
    });

    it("derives suiteName from fullName when QUnit omits it and maps nested suites", () => {
      const { qunit, emit: emitQUnit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);

      emitQUnit(
        "runEnd",
        runEndOf([], {
          childSuites: [
            {
              name: "a",
              fullName: ["a"],
              status: "passed",
              runtime: 2,
              tests: [qTest("t", { fullName: ["a", "b", "t"], status: "skipped" })],
              childSuites: [
                {
                  name: "b",
                  fullName: ["a", "b"],
                  status: "failed",
                  runtime: 1,
                  tests: [],
                  childSuites: [],
                },
              ],
            },
          ],
        }),
      );

      const [suite] = win._wdioQunitService.suiteReport.childSuites;
      expect(suite).toMatchObject({ name: "a", success: true, runtime: 2 });
      expect(suite.tests[0]).toMatchObject({ suiteName: "a > b", skipped: true, success: true });
      expect(suite.childSuites[0]).toMatchObject({ name: "b", success: false });
    });

    it("keeps passing assertions as true and todo failures as success", () => {
      const { qunit, emit: emitQUnit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);

      emitQUnit("log", { result: true, message: "ok", actual: 1, expected: 1 });
      emitQUnit("log", { result: false, todo: true, negative: true, message: "todo" });
      emitQUnit("testEnd", { fullName: ["t"], assertions: [{}, {}] });
      emitQUnit("runEnd", runEndOf([qTest("t")]));

      const [pass, todo] = win._wdioQunitService.suiteReport.tests[0].assertions;
      expect(pass).toMatchObject({ success: true, actual: true, expected: true, todo: false });
      expect(todo).toMatchObject({ success: true, todo: true, negative: true });
      expect(qunit.dump.parse).toHaveBeenCalledTimes(2);
    });

    it("clears collected state after runEnd", () => {
      const { qunit, emit: emitQUnit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);

      emitQUnit("log", { result: true });
      emitQUnit("testEnd", { fullName: ["t"], assertions: [{}] });
      expect(win._wdioQunitService.collect.tests).toHaveLength(1);
      emitQUnit("runEnd", runEndOf([qTest("t")]));
      expect(win._wdioQunitService.collect.tests).toHaveLength(0);
    });
  });

  describe("runEnd mapping errors", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function setup() {
      const { qunit, emit: emitQUnit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);
      return emitQUnit;
    }

    it("marks the report as aborted, rethrows, and completes on the next tick", () => {
      const emitQUnit = setup();
      expect(() => {
        emitQUnit("runEnd", { status: "failed", runtime: 7, fullName: [] });
      }).toThrow("did not provide the test suite structure");

      const report = win._wdioQunitService.suiteReport;
      expect(report.aborted).toContain("the process was aborted. Caused by: Error:");
      expect(report.completed).toBe(false);

      vi.advanceTimersByTime(10);
      expect(report).toMatchObject({ completed: true, success: false, runtime: 7 });
    });

    it("stringifies non-Error causes", () => {
      const emitQUnit = setup();
      const details = {
        status: "passed",
        runtime: 1,
        get tests(): never {
          // oxlint-disable-next-line no-throw-literal -- non-Error causes are what is under test
          throw "boom";
        },
      };
      expect(() => {
        emitQUnit("runEnd", details);
      }).toThrow("boom");
      expect(win._wdioQunitService.suiteReport.aborted).toMatch(/Caused by: boom$/u);
    });

    it("uses the error message when the stack is missing", () => {
      const emitQUnit = setup();
      const error = new Error("no stack");
      error.stack = undefined;
      const details = {
        status: "passed",
        runtime: 1,
        get tests(): never {
          throw error;
        },
      };
      expect(() => {
        emitQUnit("runEnd", details);
      }).toThrow("no stack");
      expect(win._wdioQunitService.suiteReport.aborted).toMatch(/Caused by: no stack$/u);
    });
  });

  describe("parent window sharing", () => {
    const passedRunEnd = {
      status: "passed",
      runtime: 1,
      fullName: [],
      tests: [],
      childSuites: [],
    };

    it("shares its reporter when the parent has no results yet", () => {
      const parent = {} as { _wdioQunitService?: WdioQunitService.Reporter };
      win.parent = parent;
      const { qunit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);
      expect(parent._wdioQunitService).toBe(win._wdioQunitService);
    });

    it("pushes new reports and replaces existing ones by suiteId", () => {
      const parentReport = makeSuiteReport({ suiteId: "parent-id" });
      const parent = {
        _wdioQunitService: {
          collect: { tests: [] },
          suiteReport: parentReport,
          results: [parentReport],
        } as WdioQunitService.Reporter,
      };
      win.parent = parent;
      const { qunit, emit: emitQUnit } = makeQUnit();
      injectQUnitReport(emit);
      assignQUnit(win, qunit);

      const own = win._wdioQunitService.suiteReport;
      expect(parent._wdioQunitService.results).toEqual([parentReport, own]);

      emitQUnit("runEnd", passedRunEnd);
      expect(parent._wdioQunitService.results).toHaveLength(2);
      expect(parent._wdioQunitService.results[1]).toBe(own);
      expect(own.completed).toBe(true);
    });

    it("ignores cross-origin parents", () => {
      win.parent = {
        get _wdioQunitService(): never {
          throw new DOMException("blocked", "SecurityError");
        },
      };
      const { qunit } = makeQUnit();
      injectQUnitReport(emit);
      expect(() => {
        assignQUnit(win, qunit);
      }).not.toThrow();
      expect(emit).toHaveBeenCalledWith("http://localhost/test.html");
    });

    it("rethrows unexpected parent access errors", () => {
      win.parent = {
        get _wdioQunitService(): never {
          throw new TypeError("unexpected");
        },
      };
      const { qunit } = makeQUnit();
      injectQUnitReport(emit);
      expect(() => {
        assignQUnit(win, qunit);
      }).toThrow("unexpected");
    });

    it("rethrows DOMExceptions that are not SecurityErrors", () => {
      win.parent = {
        get _wdioQunitService(): never {
          throw new DOMException("other", "NotFoundError");
        },
      };
      const { qunit } = makeQUnit();
      injectQUnitReport(emit);
      expect(() => {
        assignQUnit(win, qunit);
      }).toThrow("other");
    });
  });
});
