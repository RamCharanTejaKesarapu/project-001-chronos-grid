import assert from "node:assert/strict";
import test from "node:test";
import {
  buildIcsCalendar,
  computeFocusStats,
  computeGoldenOverlap,
  decodeShareState,
  defaultState,
  encodeShareState,
  localHourForUtc,
} from "../logic.mjs";

test("localHourForUtc converts IST (+5:30) and London UTC correctly", () => {
  const ref = new Date("2026-12-26T00:00:00Z");
  assert.equal(localHourForUtc(4, "Asia/Kolkata", ref), 9);
  assert.equal(localHourForUtc(13, "Europe/London", ref), 13);
});

test("computeGoldenOverlap finds shared hours across global clocks", () => {
  const state = defaultState();
  const overlaps = computeGoldenOverlap(state.clocks, new Date("2026-12-26T00:00:00Z"));
  assert.ok(Array.isArray(overlaps));
  assert.equal(overlaps.length > 0, true, "Expected at least one IST/London/NY overlap");
});

test("computeFocusStats calculates totals and longest uninterrupted streak", () => {
  const blocks = Array(24).fill("rest");
  blocks[4] = "deep";
  blocks[5] = "deep";
  blocks[6] = "deep";
  blocks[10] = "meeting";
  const stats = computeFocusStats(blocks);
  assert.equal(stats.counts.deep, 3);
  assert.equal(stats.counts.meeting, 1);
  assert.equal(stats.longestDeepStreak, 3);
});

test("buildIcsCalendar emits valid RFC 5545 wrapper and events", () => {
  const ics = buildIcsCalendar(defaultState().blocks, "2026-12-26");
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("SUMMARY:Deep Work Block\r\n"));
  assert.ok(ics.trimEnd().endsWith("END:VCALENDAR"));
});

test("encodeShareState / decodeShareState round-trips accurately", () => {
  const original = defaultState();
  original.blocks[0] = "deep";
  const restored = decodeShareState(encodeShareState(original));
  assert.deepEqual(restored, original);
});
