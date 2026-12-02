import { VEHICLES, DEFAULTS, computeTripCost, sensitivity } from "./cost-model.js";

const $ = id => document.getElementById(id);
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const rs = v => "₹" + inr.format(Math.round(v));
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const VEHICLE_FIELDS = ["kmPerLitre", "reeferLitresPerHour", "fixedPerDay", "maintPerKm", "tyresPerKm"];
const PCT_FIELDS = ["emptyReturnShare", "overheadPct", "marginPct", "gstPct"];
const PLAIN_FIELDS = ["distanceKm", "avgSpeedKmph", "loadUnloadHours", "preCoolHours", "palletsLoaded", "dieselPerLitre",
                      "tollPerKm", "driverCostPerDay", "crew", "miscPerTrip"];
const STORE = "reefer-calc-scenarios";

/* ---------- inputs ---------- */
$("vehicle").innerHTML = Object.entries(VEHICLES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");

function setVehicleFields(key) {
  const v = VEHICLES[key];
  VEHICLE_FIELDS.forEach(f => ($(f).value = v[f]));
  $("palletsLoaded").max = v.pallets;
  if (Number($("palletsLoaded").value) > v.pallets || !$("palletsLoaded").value) $("palletsLoaded").value = v.pallets;
}
function setDefaults() {
  $("vehicle").value = DEFAULTS.vehicle;
  PLAIN_FIELDS.forEach(f => ($(f).value = DEFAULTS[f]));
  PCT_FIELDS.forEach(f => ($(f).value = +(DEFAULTS[f] * 100).toFixed(2)));
  setVehicleFields(DEFAULTS.vehicle);
}
function readInputs() {
  const i = { vehicle: $("vehicle").value, vehicleOverrides: {} };
  PLAIN_FIELDS.forEach(f => (i[f] = Number($(f).value)));
  PCT_FIELDS.forEach(f => (i[f] = Number($(f).value) / 100));
  VEHICLE_FIELDS.forEach(f => (i.vehicleOverrides[f] = Number($(f).value)));
  return i;
}

/* ---------- charts ---------- */
const charts = {};
function draw(id, config) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), config);
}
function hbarOptions({ stacked = false, legend = false } = {}) {
  const ticks = { color: css("--text-secondary") };
  return {
    responsive: true, maintainAspectRatio: false, indexAxis: "y", animation: { duration: 200 },
    interaction: { mode: "nearest", axis: "y", intersect: false },
    plugins: {
      legend: { display: legend, position: "top", align: "start", labels: { color: css("--text-secondary"), boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 3 } },
      tooltip: { backgroundColor: css("--surface-1"), titleColor: css("--text-primary"), bodyColor: css("--text-secondary"),
                 borderColor: css("--border"), borderWidth: 1, padding: 10, callbacks: { label: c => ` ${c.dataset.label}: ${(c.parsed.x > 0 && stacked ? "+" : "")}${rs(c.parsed.x)}` } }
    },
    scales: {
      x: { stacked, grid: { color: css("--grid"), drawTicks: false }, border: { display: false }, ticks: { ...ticks, callback: v => inr.format(v) } },
      y: { stacked, grid: { display: false }, border: { color: css("--border") }, ticks }
    }
  };
}
function table(id, head, rows, numCols = [], totalRow = null) {
  const cell = (c, i) => `<td class="${numCols.includes(i) ? "num" : ""}">${c}</td>`;
  $(id).innerHTML = `<table><thead><tr>${head.map((h, i) => `<th class="${numCols.includes(i) ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>
    ${rows.map(r => `<tr>${r.map(cell).join("")}</tr>`).join("")}
    ${totalRow ? `<tr class="total">${totalRow.map(cell).join("")}</tr>` : ""}</tbody></table>`;
}

/* ---------- render ---------- */
let last = null;
function render() {
  let r, s;
  try {
    const input = readInputs();
    r = computeTripCost(input);
    s = sensitivity(input, 0.1);
    $("error").textContent = "";
  } catch (e) {
    $("error").textContent = e.message;
    return;
  }
  last = r;
  const hours = h => `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min`;
  const kpis = [
    ["Total trip cost", rs(r.totalCost), `${rs(r.costPerKm)} per km`],
    ["Quote at target margin", rs(r.price), r.inputs.gstPct ? `${rs(r.priceWithGst)} incl. GST` : `margin ${rs(r.margin)}`],
    ["Quote per pallet", rs(r.pricePerPallet), `cost ${rs(r.costPerPallet)} · load ${Math.round(r.loadFactor * 100)}%`],
    ["Trip time", hours(r.tripHours), `${r.tripDays} vehicle-days charged`],
    ["Diesel share of cost", Math.round(r.dieselShare * 100) + "%", "traction, reefer and return"]
  ];
  $("kpis").innerHTML = kpis.map(([l, v, d]) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div><div class="detail">${d}</div></div>`).join("");

  const lines = [...r.lines].sort((a, b) => b.amount - a.amount);
  draw("c-breakdown", { type: "bar", options: hbarOptions(), data: { labels: lines.map(l => l.label), datasets: [{
    label: "Cost", data: lines.map(l => l.amount), backgroundColor: css("--series-1"), borderRadius: 4, borderSkipped: "start", maxBarThickness: 22 }] } });
  table("t-breakdown", ["Component", "₹", "Share"], r.lines.map(l => [l.label, inr.format(Math.round(l.amount)), Math.round(l.amount / r.totalCost * 100) + "%"]),
    [1, 2], ["Total cost", inr.format(Math.round(r.totalCost)), "100%"]);

  draw("c-tornado", { type: "bar", options: hbarOptions({ stacked: true, legend: true }), data: { labels: s.map(d => d.label), datasets: [
    { label: "Input 10% lower", data: s.map(d => d.low), backgroundColor: css("--div-low"), borderRadius: 4, borderSkipped: false, maxBarThickness: 22 },
    { label: "Input 10% higher", data: s.map(d => d.high), backgroundColor: css("--div-high"), borderRadius: 4, borderSkipped: false, maxBarThickness: 22 }
  ] } });
  const signed = v => (v >= 0 ? "+" : "−") + inr.format(Math.abs(Math.round(v)));
  table("t-tornado", ["Input", "10% lower (₹)", "10% higher (₹)"], s.map(d => [d.label, signed(d.low), signed(d.high)]), [1, 2]);
  renderScenarios();
}

/* ---------- scenarios (kept in this browser only) ---------- */
function loadScenarios() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } }
function saveScenarios(list) { try { localStorage.setItem(STORE, JSON.stringify(list)); } catch { /* storage unavailable: keep in memory */ } memory = list; }
let memory = loadScenarios();
function renderScenarios() {
  if (!memory.length) { $("t-scenarios").innerHTML = "<p class='note'>No saved scenarios yet.</p>"; return; }
  table("t-scenarios", ["Scenario", "Vehicle", "Km", "Empty return", "Cost", "Quote", "Per pallet", ""],
    memory.map((s, i) => [s.name, VEHICLES[s.inputs.vehicle].label.split(" (")[0], inr.format(s.inputs.distanceKm), Math.round(s.inputs.emptyReturnShare * 100) + "%",
      rs(s.cost), rs(s.price), rs(s.perPallet), `<button type="button" class="remove" data-i="${i}">Remove</button>`]), [2, 3, 4, 5, 6]);
}
$("save").addEventListener("click", () => {
  if (!last) return;
  const name = $("scenarioName").value.trim() || `Scenario ${memory.length + 1}`;
  saveScenarios([...memory, { name, inputs: readInputs(), cost: last.totalCost, price: last.price, perPallet: last.pricePerPallet }].slice(-6));
  $("scenarioName").value = "";
  renderScenarios();
});
$("t-scenarios").addEventListener("click", e => {
  const i = e.target.dataset.i;
  if (i !== undefined) { saveScenarios(memory.filter((_, k) => k !== Number(i))); renderScenarios(); }
});

/* ---------- CSV export ---------- */
$("csv").addEventListener("click", () => {
  if (!last) return;
  const rows = [["Component", "Amount (INR)"], ...last.lines.map(l => [l.label, l.amount.toFixed(2)]),
                ["Total cost", last.totalCost.toFixed(2)], ["Quote at margin", last.price.toFixed(2)], ["GST", last.gst.toFixed(2)]];
  const blob = new Blob([rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "trip-cost-breakdown.csv" });
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- wire up ---------- */
$("vehicle").addEventListener("change", e => { setVehicleFields(e.target.value); render(); });
$("inputs").addEventListener("input", e => { if (e.target.id !== "vehicle") render(); });
$("reset").addEventListener("click", () => { setDefaults(); render(); });
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);
setDefaults();
render();
