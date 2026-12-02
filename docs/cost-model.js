/* Trip cost model for a refrigerated (reefer) truck. Pure functions, no DOM, so the
   same file runs in the browser and in the Node test suite.
   All default numbers are illustrative assumptions, not any operator's rates. */

export const VEHICLES = {
  small:  { label: "Small reefer (~3 t, 6 pallets)",   pallets: 6,  kmPerLitre: 9.0, reeferLitresPerHour: 1.0, fixedPerDay: 2500, maintPerKm: 3.0, tyresPerKm: 1.0 },
  medium: { label: "Medium reefer (~9 t, 14 pallets)", pallets: 14, kmPerLitre: 6.0, reeferLitresPerHour: 1.8, fixedPerDay: 4200, maintPerKm: 4.5, tyresPerKm: 1.6 },
  large:  { label: "Large reefer (~18 t, 24 pallets)", pallets: 24, kmPerLitre: 4.0, reeferLitresPerHour: 2.5, fixedPerDay: 6500, maintPerKm: 6.0, tyresPerKm: 2.4 }
};

export const DEFAULTS = {
  vehicle: "medium",
  distanceKm: 650,          // one way
  avgSpeedKmph: 40,
  loadUnloadHours: 6,       // both ends combined
  preCoolHours: 1,
  dieselPerLitre: 90,
  tollPerKm: 2.0,
  driverCostPerDay: 1500,
  crew: 1,
  emptyReturnShare: 0.6,    // share of return trips that run empty (no backhaul)
  emptyMileageGain: 0.15,   // empty truck goes ~15% further per litre
  palletsLoaded: 14,
  miscPerTrip: 500,         // parking, permits, weighbridge
  overheadPct: 0.08,        // admin overhead on direct cost
  marginPct: 0.12,          // target margin on selling price
  gstPct: 0
};

const num = (v, name, { min = 0, max = Infinity } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new RangeError(`${name} must be between ${min} and ${max}`);
  return n;
};

/** Validate and fill an input object; vehicle parameters can be overridden field by field. */
export function normalise(input = {}) {
  const i = { ...DEFAULTS, ...input };
  const base = VEHICLES[i.vehicle];
  if (!base) throw new RangeError(`Unknown vehicle "${i.vehicle}"`);
  const v = { ...base, ...(input.vehicleOverrides || {}) };
  return {
    vehicle: i.vehicle,
    v: {
      pallets: num(v.pallets, "Vehicle pallets", { min: 1 }),
      kmPerLitre: num(v.kmPerLitre, "Mileage", { min: 0.5 }),
      reeferLitresPerHour: num(v.reeferLitresPerHour, "Reefer fuel use"),
      fixedPerDay: num(v.fixedPerDay, "Fixed cost per day"),
      maintPerKm: num(v.maintPerKm, "Maintenance per km"),
      tyresPerKm: num(v.tyresPerKm, "Tyres per km")
    },
    distanceKm: num(i.distanceKm, "Distance", { min: 1, max: 5000 }),
    avgSpeedKmph: num(i.avgSpeedKmph, "Average speed", { min: 5, max: 90 }),
    loadUnloadHours: num(i.loadUnloadHours, "Loading and unloading hours", { max: 72 }),
    preCoolHours: num(i.preCoolHours, "Pre-cooling hours", { max: 12 }),
    dieselPerLitre: num(i.dieselPerLitre, "Diesel price", { min: 1 }),
    tollPerKm: num(i.tollPerKm, "Toll per km"),
    driverCostPerDay: num(i.driverCostPerDay, "Driver cost per day"),
    crew: num(i.crew, "Crew", { min: 1, max: 3 }),
    emptyReturnShare: num(i.emptyReturnShare, "Empty return share", { max: 1 }),
    emptyMileageGain: num(i.emptyMileageGain, "Empty mileage gain", { max: 1 }),
    palletsLoaded: num(i.palletsLoaded, "Pallets loaded", { min: 1 }),
    miscPerTrip: num(i.miscPerTrip, "Misc per trip"),
    overheadPct: num(i.overheadPct, "Overhead", { max: 1 }),
    marginPct: num(i.marginPct, "Margin", { max: 0.9 }),
    gstPct: num(i.gstPct, "GST", { max: 0.5 })
  };
}

/** Cost one loaded trip (plus the share of empty return running). Amounts in rupees. */
export function computeTripCost(input) {
  const p = normalise(input);
  const { v } = p;
  if (p.palletsLoaded > v.pallets) throw new RangeError(`Pallets loaded (${p.palletsLoaded}) exceed vehicle capacity (${v.pallets})`);

  const driveHours = p.distanceKm / p.avgSpeedKmph;
  const reeferHours = driveHours + p.loadUnloadHours + p.preCoolHours;
  const returnDriveHours = driveHours * p.emptyReturnShare;
  const tripHours = driveHours + p.loadUnloadHours + p.preCoolHours + returnDriveHours;
  const tripDays = Math.max(0.5, Math.ceil((tripHours / 24) * 2) / 2);      // billed in half-days

  const tractionFuel = (p.distanceKm / v.kmPerLitre) * p.dieselPerLitre;
  const reeferFuel = reeferHours * v.reeferLitresPerHour * p.dieselPerLitre;
  const returnKm = p.distanceKm * p.emptyReturnShare;
  const returnRunning = returnKm * (p.dieselPerLitre / (v.kmPerLitre * (1 + p.emptyMileageGain)) + v.maintPerKm + v.tyresPerKm);
  const tolls = p.tollPerKm * (p.distanceKm + returnKm);
  const crew = p.driverCostPerDay * p.crew * tripDays;
  const vehicleFixed = v.fixedPerDay * tripDays;
  const wear = p.distanceKm * (v.maintPerKm + v.tyresPerKm);

  const lines = [
    { key: "tractionFuel", label: "Diesel, loaded leg", amount: tractionFuel },
    { key: "reeferFuel", label: "Reefer unit fuel", amount: reeferFuel },
    { key: "returnRunning", label: "Empty return running", amount: returnRunning },
    { key: "tolls", label: "Tolls", amount: tolls },
    { key: "crew", label: "Driver and crew", amount: crew },
    { key: "vehicleFixed", label: "Vehicle fixed cost (time)", amount: vehicleFixed },
    { key: "wear", label: "Maintenance and tyres", amount: wear },
    { key: "misc", label: "Parking, permits, misc", amount: p.miscPerTrip }
  ];
  const direct = lines.reduce((s, l) => s + l.amount, 0);
  const overhead = direct * p.overheadPct;
  lines.push({ key: "overhead", label: "Overheads", amount: overhead });

  const totalCost = direct + overhead;
  const price = totalCost / (1 - p.marginPct);
  const gst = price * p.gstPct;
  return {
    inputs: p,
    lines,
    driveHours, reeferHours, tripHours, tripDays,
    totalCost,
    price,
    gst,
    priceWithGst: price + gst,
    margin: price - totalCost,
    costPerKm: totalCost / p.distanceKm,
    costPerPallet: totalCost / p.palletsLoaded,
    pricePerPallet: price / p.palletsLoaded,
    loadFactor: p.palletsLoaded / v.pallets,
    dieselShare: (tractionFuel + reeferFuel + returnKm * p.dieselPerLitre / (v.kmPerLitre * (1 + p.emptyMileageGain))) / totalCost
  };
}

/** Change each driver by +/- pct and report the effect on total trip cost (tornado data). */
export const SENSITIVITY_DRIVERS = [
  { key: "dieselPerLitre", label: "Diesel price" },
  { key: "distanceKm", label: "Distance" },
  { key: "kmPerLitre", label: "Truck mileage", vehicle: true },
  { key: "emptyReturnShare", label: "Empty return share", cap: 1 },
  { key: "avgSpeedKmph", label: "Average speed" },
  { key: "fixedPerDay", label: "Vehicle fixed cost", vehicle: true },
  { key: "driverCostPerDay", label: "Driver cost" },
  { key: "tollPerKm", label: "Toll rate" }
];

export function sensitivity(input, pct = 0.1) {
  const base = computeTripCost(input).totalCost;
  const p = normalise(input);
  return SENSITIVITY_DRIVERS.map(d => {
    const at = f => {
      const next = { ...input };
      if (d.vehicle) next.vehicleOverrides = { ...(input.vehicleOverrides || {}), [d.key]: p.v[d.key] * f };
      else next[d.key] = d.cap ? Math.min(d.cap, p[d.key] * f) : p[d.key] * f;
      return computeTripCost(next).totalCost - base;
    };
    return { ...d, low: at(1 - pct), high: at(1 + pct) };
  }).sort((a, b) => Math.max(Math.abs(b.low), Math.abs(b.high)) - Math.max(Math.abs(a.low), Math.abs(a.high)));
}
