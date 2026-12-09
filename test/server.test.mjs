import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../dist/server.js";
import { MAX_OBSERVATIONS, ObservationStore } from "../dist/domain.js";

const sample = (overrides = {}) => ({
  network: "5G-west",
  cellId: "cell-17",
  observedAt: "2026-12-08T12:00:00Z",
  metric: "latency_ms",
  value: 18.5,
  ...overrides,
});

test("validates measurement-specific bounds and normalizes timestamps", () => {
  const store = new ObservationStore();
  assert.equal(store.append(sample()).observedAt, "2026-12-08T12:00:00.000Z");
  assert.throws(() => store.append(sample({ value: 101, metric: "packet_loss_pct" })), /between 0 and 100/);
  assert.throws(() => store.append(sample({ value: Number.NaN })), /finite number/);
});

test("pages observations with bounded, opaque cursors", () => {
  const store = new ObservationStore();
  store.append(sample());
  store.append(sample({ cellId: "cell-18" }));
  const first = store.page("1", null);
  assert.equal(first.observations.length, 1);
  assert.ok(first.nextCursor);
  assert.equal(store.page("1", first.nextCursor).observations[0]?.id, "obs-2");
  assert.throws(() => store.page("101", null), /between 1 and 100/);
  assert.throws(() => store.page("1", "not-a-cursor"), /cursor is invalid/);
});

test("keeps only the configured observation window and expires old cursors", () => {
  const store = new ObservationStore();
  const first = store.append(sample());
  for (let index = 0; index < MAX_OBSERVATIONS; index += 1) store.append(sample());
  assert.equal(store.page("100", null).observations.length, 100);
  assert.throws(() => store.page("1", Buffer.from("v1:0").toString("base64url")), /cursor has expired/);
  assert.equal(first.id, "obs-1");
});

test("HTTP API accepts telemetry and reports validation errors", async (context) => {
  const server = createAppServer(new ObservationStore());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;

  const created = await fetch(`${base}/observations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(sample()),
  });
  assert.equal(created.status, 201);
  const invalid = await fetch(`${base}/observations?limit=0`);
  assert.equal(invalid.status, 400);
});
