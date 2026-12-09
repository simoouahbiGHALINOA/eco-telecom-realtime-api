export const MAX_OBSERVATIONS = 1_000;
export const MAX_PAGE_SIZE = 100;
export const MAX_BODY_BYTES = 16 * 1024;

export type Metric = "latency_ms" | "download_mbps" | "upload_mbps" | "packet_loss_pct";

export interface ObservationInput {
  network: string;
  cellId: string;
  observedAt: string;
  metric: Metric;
  value: number;
}

export interface Observation extends ObservationInput {
  id: string;
  receivedAt: string;
}

export interface ObservationPage {
  observations: Observation[];
  nextCursor: string | null;
  limit: number;
}

export class InputError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "InputError";
  }
}

const metricBounds: Record<Metric, readonly [number, number]> = {
  latency_ms: [0, 600_000],
  download_mbps: [0, 100_000],
  upload_mbps: [0, 100_000],
  packet_loss_pct: [0, 100],
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new InputError(`${field} must be a non-empty string of at most ${maxLength} characters`);
  }
  return value.trim();
}

export function validateObservation(value: unknown): ObservationInput {
  if (!isObject(value)) throw new InputError("body must be a JSON object");
  const network = requiredText(value.network, "network", 32);
  if (!/^[A-Za-z0-9._-]+$/.test(network)) {
    throw new InputError("network may contain only letters, numbers, dots, underscores, and hyphens");
  }
  const cellId = requiredText(value.cellId, "cellId", 64);
  const observedAt = requiredText(value.observedAt, "observedAt", 40);
  if (!Number.isFinite(Date.parse(observedAt))) throw new InputError("observedAt must be a valid date-time");
  if (typeof value.metric !== "string" || !Object.hasOwn(metricBounds, value.metric)) {
    throw new InputError("metric must be latency_ms, download_mbps, upload_mbps, or packet_loss_pct");
  }
  const metric = value.metric as Metric;
  const measurement = value.value;
  if (typeof measurement !== "number" || !Number.isFinite(measurement)) {
    throw new InputError("value must be a finite number");
  }
  const [minimum, maximum] = metricBounds[metric];
  if (measurement < minimum || measurement > maximum) {
    throw new InputError(`value for ${metric} must be between ${minimum} and ${maximum}`);
  }
  return { network, cellId, observedAt: new Date(observedAt).toISOString(), metric, value: measurement };
}

function encodeCursor(sequence: number): string {
  return Buffer.from(`v1:${sequence}`).toString("base64url");
}

function decodeCursor(cursor: string): number {
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const match = /^v1:(0|[1-9]\d*)$/.exec(decoded);
    if (!match || encodeCursor(Number(match[1])) !== cursor) throw new Error("invalid");
    const sequence = Number(match[1]);
    if (!Number.isSafeInteger(sequence)) throw new Error("invalid");
    return sequence;
  } catch {
    throw new InputError("cursor is invalid");
  }
}

export class ObservationStore {
  private readonly items: Array<{ sequence: number; observation: Observation }> = [];
  private nextSequence = 1;

  append(value: unknown, receivedAt = new Date()): Observation {
    const input = validateObservation(value);
    const sequence = this.nextSequence++;
    const observation: Observation = {
      ...input,
      id: `obs-${sequence}`,
      receivedAt: receivedAt.toISOString(),
    };
    this.items.push({ sequence, observation });
    if (this.items.length > MAX_OBSERVATIONS) this.items.shift();
    return observation;
  }

  page(limitValue: string | null, cursorValue: string | null): ObservationPage {
    const limit = limitValue === null ? 50 : Number(limitValue);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw new InputError(`limit must be an integer between 1 and ${MAX_PAGE_SIZE}`);
    }
    const latest = this.nextSequence - 1;
    const earliest = this.items[0]?.sequence ?? this.nextSequence;
    const after = cursorValue === null ? earliest - 1 : decodeCursor(cursorValue);
    if (after > latest) throw new InputError("cursor is ahead of the latest observation");
    if (cursorValue !== null && after < earliest - 1) {
      throw new InputError("cursor has expired; restart pagination", 410);
    }

    const matching = this.items.filter((item) => item.sequence > after);
    const selected = matching.slice(0, limit);
    const hasMore = matching.length > selected.length;
    const lastSequence = selected.at(-1)?.sequence ?? after;
    return {
      observations: selected.map((item) => item.observation),
      nextCursor: hasMore ? encodeCursor(lastSequence) : null,
      limit,
    };
  }
}
