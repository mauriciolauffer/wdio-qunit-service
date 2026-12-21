import type { Services } from "@wdio/types";
import type WdioQunitService from "./types/wdio.js";
import { join } from "node:path";
import { URL } from "node:url";
import logger from "@wdio/logger";
import { SevereServiceError } from "webdriverio";
import { injectQUnitReport, getQUnitSuiteReport } from "./qunit-browser.js";
import { sharedContext } from "./sharedContext.js";
import { generateTestCases } from "./mapper.js";

const log = logger("wdio-qunit-service");

type QUnitServiceEntry = Extract<Services.ServiceEntry, unknown[]>;

function isQUnitServiceEntry(service: Services.ServiceEntry): service is QUnitServiceEntry {
  return Array.isArray(service) && (service as unknown[]).includes("qunit");
}

function hasPaths(option: unknown): option is WdioQunitService.ServiceOption {
  const paths = (option as WdioQunitService.ServiceOption | undefined)?.paths;
  return Array.isArray(paths) && paths.length > 0;
}

/**
 * Get QUnit service configuration
 */
function getServiceConfig(
  services: Services.ServiceEntry[] = [],
): WdioQunitService.ServiceOption | undefined {
  return services.filter(isQUnitServiceEntry).flat().find(hasPaths);
}

const ALLOWED_URL_PROTOCOLS = ["http:", "https:", "file:"];

function isValidUrl(path: string, baseUrl?: string): boolean {
  try {
    const { protocol } = new URL(path, baseUrl);
    if (ALLOWED_URL_PROTOCOLS.includes(protocol)) {
      return true;
    }
    log.warn(`Unsupported URL protocol "${protocol}": ${path}`);
  } catch (err) {
    log.warn(`Invalid URL: ${path} (base: ${baseUrl}). ${(err as Error).message}`);
  }
  return false;
}

/**
 * Get path to the QUnit HTML files
 */
function getQUnitHtmlFiles(paths: string[], baseUrl?: string): string[] {
  return paths.filter((path) => isValidUrl(path, baseUrl));
}

function resolveQUnitHtmlFiles(config: Pick<WebdriverIO.Config, "services" | "baseUrl">): string[] {
  const serviceConfig = getServiceConfig(config?.services);
  return getQUnitHtmlFiles(serviceConfig?.paths ?? [], config?.baseUrl);
}

/**
 * Use QUnit events to get test results when QUnit run has ended
 */
async function getQunitResultsFromBrowser(
  browserInstance: WebdriverIO.Browser,
  getUnsupportedQUnitError: () => Error | undefined,
): Promise<WdioQunitService.SuiteReport[]> {
  log.debug("Waiting for QUnit...");
  await browserInstance.waitUntil(
    () => {
      // The injection event can arrive after this command started: stop waiting as soon as it does
      if (getUnsupportedQUnitError()) {
        return true;
      }
      return browserInstance.execute(
        () =>
          window?._wdioQunitService?.results?.filter?.((result) => !result.completed).length === 0,
      );
    },
    {
      timeoutMsg:
        "QUnit took too long to complete. Consider increasing waitforTimeout in wdio.conf.js. See https://webdriver.io/docs/timeouts/#waitfor-timeout",
    },
  );
  const unsupportedQUnitError = getUnsupportedQUnitError();
  if (unsupportedQUnitError) {
    throw unsupportedQUnitError;
  }
  return browserInstance.execute(getQUnitSuiteReport);
}

/**
 * Get QUnit results
 */
async function getQUnitResults(
  browserInstance: WebdriverIO.Browser,
  getUnsupportedQUnitError: () => Error | undefined,
): Promise<WdioQunitService.SuiteReport[]> {
  log.info("Getting QUnit results...");
  const qunitResults = await getQunitResultsFromBrowser(browserInstance, getUnsupportedQUnitError);
  qunitResults.forEach((result) => {
    generateTestCases(result);
  });
  return qunitResults;
}

const UNSUPPORTED_QUNIT_PREFIX = "ERROR:";

class UnsupportedQUnitError extends SevereServiceError {
  constructor(foundVersion: string) {
    super(
      `Unsupported QUnit version (found: ${foundVersion}). This plugin requires QUnit 2.24.0 or newer, with QUnit.log and QUnit.on.`,
    );
    this.name = "UnsupportedQUnitError";
  }
}

export default class QUnitService implements Services.ServiceInstance {
  async before(
    _capabilities: Parameters<NonNullable<Services.ServiceInstance["before"]>>[0],
    _specs: string[],
    browserInstance: WebdriverIO.Browser,
  ): Promise<void> {
    log.debug("Executing before hook...");
    let unsupportedQUnitError: Error | undefined;
    browserInstance.addCommand("getQUnitResults", function (this: WebdriverIO.Browser) {
      return getQUnitResults(this, () => unsupportedQUnitError);
    });
    const script = await browserInstance.addInitScript(injectQUnitReport);
    script.on("data", (href: string) => {
      // Errors thrown inside this listener never reach WDIO's hook handling,
      // so keep the failure and raise it from getQUnitResults instead.
      unsupportedQUnitError = href.startsWith(UNSUPPORTED_QUNIT_PREFIX)
        ? new UnsupportedQUnitError(href.slice(UNSUPPORTED_QUNIT_PREFIX.length))
        : undefined;
      if (unsupportedQUnitError) {
        log.error(unsupportedQUnitError.message);
        return;
      }
      log.info(`QUnit reporter injected at ${href}`);
    });
  }

  beforeSession(config: Omit<WebdriverIO.Config, "capabilities">): void {
    log.debug("Executing beforeSession hook...");
    const files = resolveQUnitHtmlFiles(config);
    if (files.length > 0) {
      sharedContext.qunitHtmlFiles = files;
    }
  }
}

class CustomLauncher implements Services.ServiceInstance {
  onPrepare(config: WebdriverIO.Config): void {
    log.debug("Executing onPrepare launcher...");
    if (resolveQUnitHtmlFiles(config).length > 0) {
      config.specs?.push(join(import.meta.dirname, "default.test.js"));
    }
  }
}

export { WdioQunitService, getServiceConfig, getQUnitHtmlFiles };
export const launcher = CustomLauncher;
