import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { MAX_BODY_BYTES, InputError, ObservationStore } from "./domain.js";

const port = Number(process.env.PORT ?? 4173);
const store = new ObservationStore();

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  let text = "";
  let bytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > MAX_BODY_BYTES) throw new InputError(`request body exceeds ${MAX_BODY_BYTES} bytes`, 413);
    text += buffer.toString("utf8");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InputError("request body must contain valid JSON");
  }
}

export function createAppServer(observations = new ObservationStore()) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET" && url.pathname === "/health") {
        return send(response, 200, {
          status: "ok",
          service: "eco-telecom-realtime-api",
          maxObservations: 1_000,
          maxPageSize: 100,
        });
      }
      if (url.pathname === "/observations" && request.method === "GET") {
        return send(response, 200, observations.page(url.searchParams.get("limit"), url.searchParams.get("cursor")));
      }
      if (url.pathname === "/observations" && request.method === "POST") {
        const observation = observations.append(await readJson(request));
        return send(response, 201, observation);
      }
      return send(response, 404, { error: "not found" });
    } catch (error) {
      const status = error instanceof InputError ? error.statusCode : 500;
      const message = error instanceof Error ? error.message : "internal server error";
      return send(response, status, { error: message });
    }
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  createAppServer(store).listen(port, "127.0.0.1", () => {
    console.log(`eco-telecom-realtime-api listening on http://127.0.0.1:${port}`);
  });
}
