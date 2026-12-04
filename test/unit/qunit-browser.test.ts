import { describe, it, expect, beforeEach, vi } from "vitest";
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
    crypto: { randomUUID: vi.fn().mockReturnValue("mock-uuid") },
    location: { href: "http://localhost/test.html" },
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

  it("does not initialize when QUnit has no event API", () => {
    injectQUnitReport(emit);
    assignQUnit(win, {} as QUnit);
    expect(win._wdioQunitService).toBeUndefined();
    expect(emit).not.toHaveBeenCalled();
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
              actual: "a",
              expected: "b",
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
});
