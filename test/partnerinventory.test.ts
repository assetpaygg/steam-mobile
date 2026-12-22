import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { resolveMobileProfile } from "../src/core/mobileProfile.js";
import { HttpClient, type HttpResponse, type RequestOptions } from "../src/http/HttpClient.js";
import type { WebApiClient } from "../src/http/webApi.js";
import type { SessionManager } from "../src/session/SessionManager.js";
import { TradeNamespace } from "../src/trade/TradeNamespace.js";

const partner = { steamId: "76561198006409530", token: "abcdefgh" };

class FakeHttp {
  requests: { url: string; opts: RequestOptions }[] = [];
  constructor(private readonly queue: (Partial<HttpResponse<unknown>> | Error)[]) {}
  async getSessionId(): Promise<string> {
    return "sid";
  }
  async get(url: string, opts: RequestOptions = {}): Promise<HttpResponse<unknown>> {
    this.requests.push({ url, opts });
    const next = this.queue.shift();
    if (next instanceof Error) throw next;
    return { statusCode: 200, headers: {}, body: undefined, ...next };
  }
}

function makeTrade(http: FakeHttp): TradeNamespace {
  return new TradeNamespace(
    {} as WebApiClient,
    http as unknown as HttpClient,
    { async getAccessToken() {} } as unknown as SessionManager,
    {} as never,
  );
}

const page = (more_start?: number) => ({
  body: { success: true, rgInventory: {}, rgDescriptions: {}, more: !!more_start, more_start },
});

describe("TradeNamespace.getInventory request controls", () => {
  it("applies the timeout and signal to every page", async () => {
    const http = new FakeHttp([page(2000), page()]);
    const { signal } = new AbortController();
    await makeTrade(http).getInventory(partner, 730, "2", { timeoutMs: 10_000, signal });
    expect(http.requests).toHaveLength(2);
    for (const { opts } of http.requests) {
      expect(opts.timeoutMs).toBe(10_000);
      expect(opts.signal).toBe(signal);
    }
  });

  it("applies them to the trade page scrape after a failed load", async () => {
    const http = new FakeHttp([
      { body: { success: false } },
      { body: '<div id="error_msg">This profile is private.</div>' },
    ]);
    await expect(
      makeTrade(http).getInventory(partner, 730, "2", { timeoutMs: 10_000 }),
    ).rejects.toThrow("This profile is private.");
    expect(http.requests[1]!.opts.timeoutMs).toBe(10_000);
  });

  it("sends no timeout when none is given, so the client default stays", async () => {
    const http = new FakeHttp([page()]);
    await makeTrade(http).getInventory(partner, 730);
    expect(http.requests[0]!.opts).not.toHaveProperty("timeoutMs");
  });

  it("surfaces an abort during the scrape instead of a Steam error", async () => {
    const controller = new AbortController();
    const http = new FakeHttp([{ body: { success: false, error: "nope" } }]);
    const get = http.get.bind(http);
    http.get = async (url, opts) => {
      if (http.requests.length === 1) {
        controller.abort();
        throw controller.signal.reason;
      }
      return get(url, opts);
    };
    await expect(
      makeTrade(http).getInventory(partner, 730, "2", { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

// Steam can hang before the headers or halfway through the body; both must end at the timeout.
describe("HttpClient timeoutMs", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  it.each(["headers", "body"])("ends a request that hangs on the %s", async (stage) => {
    server = createServer((_req, res) => {
      if (stage === "body") {
        res.writeHead(200, { "content-length": "100" });
        res.write("{");
      }
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const http = new HttpClient({ profile: resolveMobileProfile("ios") });
    const t0 = performance.now();
    await expect(http.get(`http://127.0.0.1:${port}/`, { timeoutMs: 300 })).rejects.toThrow();
    expect(performance.now() - t0).toBeLessThan(3_000);
  });
});
