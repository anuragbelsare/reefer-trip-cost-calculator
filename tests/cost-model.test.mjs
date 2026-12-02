// Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTripCost, sensitivity, DEFAULTS, VEHICLES } from "../docs/cost-model.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("cost lines add up to the total", () => {
  const r = computeTripCost({});
  close(r.lines.reduce((s, l) => s + l.amount, 0), r.totalCost);
});

test("price applies margin on selling price", () => {
  const r = computeTripCost({ marginPct: 0.2 });
  close(r.price * (1 - 0.2), r.totalCost);
  close(r.margin, r.price - r.totalCost);
});

test("hand-checked example: medium reefer, 650 km, defaults", () => {
  const r = computeTripCost({});
  const v = VEHICLES.medium;
  const d = DEFAULTS;
  close(r.lines.find(l => l.key === "tractionFuel").amount, (650 / v.kmPerLitre) * d.dieselPerLitre);       // 9,750
  close(r.driveHours, 650 / 40);                                                                            // 16.25 h
  close(r.lines.find(l => l.key === "reeferFuel").amount, (16.25 + 6 + 1) * 1.8 * 90);                      // 3,766.5
  // trip = 16.25 + 7 + 0.6 * 16.25 = 33 h -> 1.5 days (half-day steps)
  assert.equal(r.tripDays, 1.5);
  close(r.lines.find(l => l.key === "crew").amount, 1500 * 1.5);
  close(r.lines.find(l => l.key === "tolls").amount, 2 * (650 + 390));
});

test("no backhaul costs more than a full backhaul", () => {
  const empty = computeTripCost({ emptyReturnShare: 1 }).totalCost;
  const full = computeTripCost({ emptyReturnShare: 0 }).totalCost;
  assert.ok(empty > full);
});

test("cost rises with diesel price and falls with mileage", () => {
  assert.ok(computeTripCost({ dieselPerLitre: 100 }).totalCost > computeTripCost({ dieselPerLitre: 90 }).totalCost);
  assert.ok(computeTripCost({ vehicleOverrides: { kmPerLitre: 7 } }).totalCost < computeTripCost({}).totalCost);
});

test("per-pallet cost uses pallets actually loaded", () => {
  const r = computeTripCost({ palletsLoaded: 7 });
  close(r.costPerPallet, r.totalCost / 7);
  close(r.loadFactor, 0.5);
});

test("short trips are billed at least half a day", () => {
  assert.equal(computeTripCost({ distanceKm: 20, loadUnloadHours: 1, preCoolHours: 0 }).tripDays, 0.5);
});

test("rejects invalid input", () => {
  assert.throws(() => computeTripCost({ distanceKm: 0 }), RangeError);
  assert.throws(() => computeTripCost({ palletsLoaded: 30 }), /exceed vehicle capacity/);
  assert.throws(() => computeTripCost({ vehicle: "rocket" }), /Unknown vehicle/);
  assert.throws(() => computeTripCost({ marginPct: 1 }), RangeError);
});

test("sensitivity: diesel up raises cost, mileage up lowers it, sorted by impact", () => {
  const s = sensitivity({}, 0.1);
  const diesel = s.find(d => d.key === "dieselPerLitre");
  const mileage = s.find(d => d.key === "kmPerLitre");
  assert.ok(diesel.high > 0 && diesel.low < 0);
  assert.ok(mileage.high < 0 && mileage.low > 0);
  const impact = d => Math.max(Math.abs(d.low), Math.abs(d.high));
  for (let i = 1; i < s.length; i++) assert.ok(impact(s[i - 1]) >= impact(s[i]));
});
