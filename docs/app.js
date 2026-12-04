import { VEHICLES, DEFAULTS, computeTripCost, sensitivity } from "./cost-model.js";

/* Page logic for the calculator. All figures come from cost-model.js (unit-tested);
   this file only reads the inputs and draws the results. */
const $ = id => document.getElementById(id);
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const rs = v => "₹" + inr.format(Math.round(v));
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const VEHICLE_FIELDS = ["kmPerLitre", "reeferLitresPerHour", "fixedPerDay", "maintPerKm", "tyresPerKm"];
const PCT_FIELDS = ["emptyReturnShare", "overheadPct", "marginPct", "gstPct"];
const PLAIN_FIELDS = ["distanceKm", "avgSpeedKmph", "loadUnloadHours", "preCoolHours", "palletsLoaded", "dieselPerLitre",
                      "tollPerKm", "driverCostPerDay", "crew", "miscPerTrip"];
const STORE = "reefer-calc-scenarios";

/* theme */
const C = { blue: "#5aa2ff", teal: "#2dd4bf", red: "#f87171", ink: "#e8eef7", ink2: "#a9b8cc", ink3: "#8b9bb2",
            grid: "rgba(148, 163, 184, .10)", axis: "rgba(148, 163, 184, .22)", tip: "#16243a" };
if (window.Chart) {
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 11.5;
  Chart.defaults.color = C.ink3;
}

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

/* ---------- quick what-if sliders: each one writes into the matching input above ---------- */
const QUICK = {
  distanceKm: v => `${inr.format(v)} km`,
  dieselPerLitre: v => `₹${v} / L`,
  emptyReturnShare: v => `${v}%`,
  palletsLoaded: v => `${v}`
};
function paintTrack(el) {
  const p = (el.value - el.min) / (el.max - el.min) * 100;
  el.style.setProperty("--p", Math.min(Math.max(p, 0), 100) + "%");
}
function syncQuick() {
  $("q-palletsLoaded").max = $("palletsLoaded").max || 14;
  $("q-cap").textContent = $("palletsLoaded").max || 14;
  Object.entries(QUICK).forEach(([k, fmt]) => {
    const v = Number($(k).value), s = $("q-" + k);
    s.value = v;                                  // the browser clamps to the slider's range
    $("qo-" + k).textContent = fmt(v);
    s.setAttribute("aria-valuetext", fmt(v));
    paintTrack(s);
  });
}
Object.keys(QUICK).forEach(k => $("q-" + k).addEventListener("input", e => { $(k).value = e.target.value; render(true); }));

/* ---------- charts ---------- */
const charts = {};
let first = true;
function draw(id, config) {
  if (!window.Chart) return;
  if (charts[id]) charts[id].destroy();
  config.options.animation = reduce ? false : { duration: first ? 900 : 200, easing: "easeOutCubic" };
  charts[id] = new Chart($(id), config);
}
function hbarOptions({ stacked = false, legend = false } = {}) {
  const ticks = { color: C.ink2, padding: 8 };
  return {
    responsive: true, maintainAspectRatio: false, indexAxis: "y",
    interaction: { mode: "nearest", axis: "y", intersect: false },
    plugins: {
      legend: { display: legend, position: "top", align: "end", labels: { color: C.ink2, boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 3, padding: 14 } },
      tooltip: { backgroundColor: C.tip, titleColor: C.ink, bodyColor: C.ink2, borderColor: "rgba(148, 163, 184, .28)", borderWidth: 1,
                 padding: 11, cornerRadius: 10, titleFont: { weight: "700" },
                 callbacks: { label: c => ` ${c.dataset.label}: ${(c.parsed.x > 0 && stacked ? "+" : "")}${rs(c.parsed.x)}` } }
    },
    scales: {
      x: { stacked, grid: { color: C.grid, drawTicks: false }, border: { display: false }, ticks: { color: C.ink3, padding: 8, callback: v => inr.format(v) } },
      y: { stacked, grid: { display: false }, border: { color: C.axis }, ticks }
    }
  };
}
function table(id, head, rows, numCols = [], totalRow = null) {
  const cell = (c, i) => `<td class="${numCols.includes(i) ? "num" : ""}">${c}</td>`;
  $(id).innerHTML = `<table><thead><tr>${head.map((h, i) => `<th class="${numCols.includes(i) ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>
    ${rows.map(r => `<tr>${r.map(cell).join("")}</tr>`).join("")}
    ${totalRow ? `<tr class="total">${totalRow.map(cell).join("")}</tr>` : ""}</tbody></table>`;
}

/* breakdown bars: one row per cost line, kept in place so the widths animate and the ranking re-sorts */
const barRows = {};
function renderBars(r) {
  const max = Math.max(...r.lines.map(l => l.amount)) || 1;
  [...r.lines].sort((a, b) => b.amount - a.amount).forEach((l, i) => {
    let li = barRows[l.key];
    if (!li) {
      li = document.createElement("li");
      li.innerHTML = `<span class="b-name"></span><span class="b-val"></span><span class="b-track"><i></i></span>`;
      $("bars").appendChild(li);
      barRows[l.key] = li;
    }
    li.style.order = String(i);
    li.classList.toggle("top", i === 0);
    li.querySelector(".b-name").textContent = l.label;
    li.querySelector(".b-val").textContent = rs(l.amount);
    li.querySelector("i").style.setProperty("--w", (l.amount / max * 100).toFixed(1) + "%");
  });
  $("bd-total").textContent = rs(r.totalCost);
}

/* ---------- render ---------- */
let last = null;
const shown = {};
function render(animate = false) {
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
  syncQuick();
  $("rf-route").textContent = `${inr.format(r.inputs.distanceKm)} km one way`;
  $("rf-back").style.setProperty("--empty", String(0.15 + 0.85 * Math.min(Math.max(r.inputs.emptyReturnShare, 0), 1)));

  const hours = h => `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min`;
  const kpis = [
    ["blue", "Total trip cost", rs(r.totalCost), `${rs(r.costPerKm)} per km`],
    ["green", "Quote at target margin", rs(r.price), r.inputs.gstPct ? `${rs(r.priceWithGst)} incl. GST` : `margin ${rs(r.margin)}`],
    ["amber", "Quote per pallet", rs(r.pricePerPallet), `cost ${rs(r.costPerPallet)} · load ${Math.round(r.loadFactor * 100)}%`],
    ["violet", "Trip time", hours(r.tripHours), `${r.tripDays} vehicle-days charged`],
    ["teal", "Diesel share of cost", Math.round(r.dieselShare * 100) + "%", "traction, reefer and return"]
  ];
  $("kpis").innerHTML = kpis.map(([c, l, v, d], i) => `<div class="kpi c-${c}"><div class="kpi-label">${l}</div>
    <div class="kpi-value${animate && shown[i] !== undefined && shown[i] !== v ? " bump" : ""}">${v}</div><div class="kpi-detail">${d}</div></div>`).join("");
  kpis.forEach(([, , v], i) => (shown[i] = v));

  renderBars(r);
  table("t-breakdown", ["Component", "₹", "Share"], r.lines.map(l => [l.label, inr.format(Math.round(l.amount)), Math.round(l.amount / r.totalCost * 100) + "%"]),
    [1, 2], ["Total cost", inr.format(Math.round(r.totalCost)), "100%"]);

  draw("c-tornado", { type: "bar", options: hbarOptions({ stacked: true, legend: true }), data: { labels: s.map(d => d.label), datasets: [
    { label: "Input 10% lower", data: s.map(d => d.low), backgroundColor: C.teal, borderRadius: 6, borderSkipped: false, maxBarThickness: 22 },
    { label: "Input 10% higher", data: s.map(d => d.high), backgroundColor: C.red, borderRadius: 6, borderSkipped: false, maxBarThickness: 22 }
  ] } });
  const signed = v => (v >= 0 ? "+" : "−") + inr.format(Math.abs(Math.round(v)));
  table("t-tornado", ["Input", "10% lower (₹)", "10% higher (₹)"], s.map(d => [d.label, signed(d.low), signed(d.high)]), [1, 2]);
  renderScenarios();
  first = false;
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
$("vehicle").addEventListener("change", e => { setVehicleFields(e.target.value); render(true); });
$("inputs").addEventListener("input", e => { if (e.target.id !== "vehicle") render(true); });
$("reset").addEventListener("click", () => { setDefaults(); render(true); });
setDefaults();
render();
