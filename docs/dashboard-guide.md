# Dashboard Guide

## Overview
Dashboard name: `uberclone-dashboard`
Location: AWS Console → CloudWatch → Dashboards → uberclone-dashboard

This guide explains how to read each widget, what normal looks like,
and what to do when something looks wrong.

---

## Dashboard Layout

```
┌─────────────────────────┬─────────────────────────┐
│   🚗 Hailing Speed      │   📱 Ride Demand         │
│   (Request Latency p99) │   (Rides Requested)      │
├─────────────────────────┼─────────────────────────┤
│   💔 Stranded Riders    │   🟢 Drivers Online      │
│   (Match Failures)      │   (Driver Availability)  │
├─────────────────────────┼─────────────────────────┤
│   💰 Money Rolling In   │   ⚡ Surge Pressure      │
│   (Fare Revenue)        │   (Surge Multiplier)     │
├─────────────────────────┴─────────────────────────┤
│   🚪 Riders Bailing (Cancellation Rate)            │
├────────────────────────────────────────────────────┤
│   💻 EC2 CPU / 🧠 Memory / 💾 Disk                │
└────────────────────────────────────────────────────┘
```

Critical metrics are top-left — that's where eyes go first in an incident.

---

## Widget by Widget

### 🚗 Hailing Speed — Request Latency (p99)
**What it shows:** How long API requests take to complete, measured at
the 99th percentile. Three lines: /rides/request, /health, /drivers/available.

**How to read it:**
- Flat lines under 200ms = healthy
- Lines creeping up = system getting slow
- Sudden spike = something is wrong right now

**Normal range:** 50ms — 200ms  
**Warning:** Above 500ms  
**Critical:** Above 2000ms  

**What to do if elevated:**
1. Check CPU widget — is the instance overloaded?
2. Check Stranded Riders — are errors also spiking?
3. Run Logs Insights query for slow requests:
```
fields @timestamp, path, durationMs, correlationId
| filter durationMs > 500
| sort durationMs desc
| limit 20
```

---

### 📱 Ride Demand — Rides Requested
**What it shows:** How many ride requests are coming in per time period.
This is your traffic/rate Golden Signal.

**How to read it:**
- Steady line = normal traffic
- Sudden drop to zero = app may be unreachable
- Sudden spike = demand surge, watch driver availability

**Normal range:** Depends on traffic script rate  
**Concerning:** Drops to zero unexpectedly  

**What to do if it drops to zero:**
1. Check `/health` endpoint — is the app still running?
2. Check EC2 CPU and memory — did the app crash?
3. SSH in and run: `ps aux | grep node`

---

### 💔 Stranded Riders — Ride Match Failures
**What it shows:** How many ride requests failed because no driver
was available. This is your error rate Golden Signal.

**How to read it:**
- Flat at zero = all riders getting matched
- Any spike = riders being turned away, zero revenue
- Sustained high value = serious supply problem

**Normal range:** Zero  
**Concerning:** Any value above zero sustained for 2+ minutes  

**What to do if spiking:**
1. Check Drivers Online widget immediately
2. If drivers = 0: `curl http://localhost:3000/chaos?mode=restoreDrivers`
3. Register more drivers:
```bash
for i in {1..5}; do
  curl -X POST http://localhost:3000/drivers/register \
    -H "Content-Type: application/json" \
    -d '{"location":"downtown"}'
done
```

---

### 🟢 Drivers Online — Driver Availability
**What it shows:** Current number of available drivers. Single large
number — the most important operational snapshot on the dashboard.

**How to read it:**
- 3-5 = healthy, rides will match successfully
- 1-2 = tight supply, surge pricing likely active
- 0 = critical, every ride request will fail

**Normal range:** 3-5  
**Warning:** Below 2  
**Critical:** 0  

---

### 💰 Money Rolling In — Fare Revenue
**What it shows:** Revenue generated per time period. Stacked area
fills in over time showing accumulating value.

**How to read it:**
- Growing area = rides completing, revenue flowing
- Flat line = no rides completing (but may still be requested)
- Useful to correlate with Rides Requested — if demand is high
  but revenue is flat, rides are being requested but not completing

**Normal range:** Steadily increasing during operating hours  

---

### ⚡ Surge Pressure — Surge Multiplier
**What it shows:** Current pricing multiplier as a gauge (1.0 to 3.0).
Like a speedometer for pricing pressure.

**How to read it:**
- Needle at 1.0 (green) = normal pricing, plenty of drivers
- Needle at 1.5 = light surge, some drivers busy
- Needle at 2.0 = medium surge, drivers scarce
- Needle at 3.0 (red) = maximum surge, almost no drivers available

**Normal range:** 1.0  
**Concerning:** Above 2.0 for extended period  

---

### 🚪 Riders Bailing — Cancellation Rate
**What it shows:** Percentage of requested rides that get cancelled,
as a trend over time.

**How to read it:**
- Flat line under 20% = normal, some cancellations are expected
- Trending upward = riders cancelling more — could indicate long
  wait times, surge pricing too high, or driver quality issues
- Spike to 100% = chaos injection or serious matching problem

**Normal range:** Under 20%  
**Concerning:** Above 30%  

---

### 💻 EC2 CPU Utilization
**What it shows:** How hard the EC2 instance processor is working.

**How to read it:**
- Under 50% = healthy
- 50-70% = moderate load, keep an eye on it
- Above 70% = Node.js event loop starts queuing, latency will rise
- At 100% = app is effectively frozen

**Normal range:** 5-30% during normal traffic  
**Warning:** Above 70%  

---

### 🧠 Memory Usage
**What it shows:** Percentage of EC2 RAM in use (from CloudWatch Agent).

**How to read it:**
- Slowly creeping up over hours = possible memory leak in the app
  (rides/drivers objects growing without cleanup)
- Sudden spike = large traffic burst loading many objects into memory
- Above 90% = Node.js may crash with out-of-memory error

**Normal range:** Under 60%  
**Warning:** Above 80%  

---

### 💾 Disk Usage
**What it shows:** Percentage of EC2 disk space used (from CloudWatch Agent).

**How to read it:**
- Slowly growing = app.log file accumulating log entries
- This WILL grow over time as long as the app is running and logging
- At 100% = app cannot write logs, CloudWatch Agent stops shipping,
  system goes completely blind

**Normal range:** Under 50%  
**Warning:** Above 70%  

**What to do if disk is filling:**
```bash
# Check log file size
du -sh ~/app/app.log

# Rotate the log (truncate it)
> ~/app/app.log

# Or keep only last 10000 lines
tail -10000 ~/app/app.log > /tmp/app.log.tmp
mv /tmp/app.log.tmp ~/app/app.log
```

---

## Quick Troubleshooting Reference

| Symptom | First widget to check | Second widget to check |
|---|---|---|
| Riders complaining app is slow | 🚗 Hailing Speed | 💻 CPU |
| No rides completing | 💔 Stranded Riders | 🟢 Drivers Online |
| Revenue flatlined | 💰 Money Rolling In | 📱 Ride Demand |
| Prices seem high | ⚡ Surge Pressure | 🟢 Drivers Online |
| App unreachable | 📱 Ride Demand | 💻 CPU + 🧠 Memory |
| Logs stopped appearing | 💾 Disk | 💻 CPU |

---

## Useful Logs Insights Queries

**All errors in last 30 minutes:**
```
fields @timestamp, level, message, correlationId
| filter level = "ERROR" or level = "WARN"
| sort @timestamp desc
| limit 50
```

**Slowest requests:**
```
fields @timestamp, path, durationMs, correlationId
| filter durationMs > 500
| sort durationMs desc
| limit 20
```

**Trace a single request by correlation ID:**
```
fields @timestamp, message, rideId, status, durationMs
| filter correlationId = "PASTE-ID-HERE"
| sort @timestamp asc
```

**Ride failure rate by time:**
```
fields @timestamp, message
| filter message = "No drivers available"
| stats count() as failures by bin(5m)
```