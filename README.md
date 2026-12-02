# Reefer trip cost calculator

A browser tool that estimates the **full cost and a quote** for one refrigerated (reefer) truck
trip, shows where the money goes, and which assumptions move the cost most.

**Live app:** https://anuragbelsare.github.io/reefer-trip-cost-calculator/

> Every default (vehicle mileage, fixed cost per day, diesel price, toll rate and so on) is an
> illustrative assumption for demonstration. Replace them with your own figures. It is not a
> tariff and not tax advice.

## What it does

- **Costs a trip from first principles:** loaded-leg diesel, reefer-unit fuel for the hours the
  load must stay cold (driving + loading/unloading + pre-cooling), the share of return trips
  that run empty, tolls on both legs, crew and vehicle fixed cost charged by time (half-day
  steps), maintenance and tyres per km, parking and permits, then overheads.
- **Prices it:** quote at a target margin on selling price (`price = cost ÷ (1 − margin)`),
  optional GST, and quote per pallet at the actual load factor.
- **Sensitivity (tornado) chart:** moves each driver 10% down and up and ranks them by impact on
  cost, so you see at a glance that distance, diesel price and truck mileage dominate.
- **Scenario comparison:** save routes, vehicles or backhaul assumptions and compare them side
  by side (kept in your browser only), and download the breakdown as CSV.

## Cost model

```
drive hours      = distance ÷ average speed
reefer hours     = drive hours + loading/unloading + pre-cooling
trip days        = (drive + loading + pre-cooling + empty-return drive hours) ÷ 24, rounded up to 0.5
diesel, loaded   = distance ÷ km per litre × diesel price
reefer fuel      = reefer hours × litres per hour × diesel price
empty return     = distance × empty share × (diesel ÷ (km/L × 1.15) + maintenance/km + tyres/km)
tolls            = toll per km × (distance + distance × empty share)
crew             = driver cost per day × crew × trip days
vehicle fixed    = fixed cost per day × trip days          (EMI or depreciation, insurance, permits)
wear             = distance × (maintenance/km + tyres/km)
total cost       = sum of the above + misc, plus overhead %
quote            = total cost ÷ (1 − target margin)
```

The logic is in [`docs/cost-model.js`](docs/cost-model.js): pure functions with input
validation, shared by the page and the tests.

## Tests

```powershell
node --test "tests/*.test.mjs"
```

Nine tests cover: lines summing to the total, the margin formula, a hand-checked worked example,
backhaul and diesel/mileage direction, per-pallet maths at part load, the half-day minimum,
input validation, and sensitivity ordering.

## Run locally

```powershell
python -m http.server 8000 --directory docs   # then browse to http://localhost:8000
```

No build step and no dependencies except Chart.js from a CDN.

## About

Built by Anurag Belsare with AI-assisted development, as a portfolio piece on logistics costing:
turning operating assumptions into a defensible cost and price, and showing which assumptions
matter. All numbers are illustrative.

MIT licence.
