# Incident Reports

## Summary

| # | Title | Severity | Date | Status |
|---|-------|----------|------|--------|
| 1 | No Drivers — Complete Supply Failure | Critical | 2026-05-28 | Resolved |
| 2 | CPU Spike — Latency Degradation | Warning | 2026-05-28 | Resolved |
| 3 | Error Spike — Matching Service Failure | Critical | 2026-05-28 | Resolved |
| 4 | Multi-Factor Cascading Failure | Critical | 2026-05-28 | Resolved |

---

## Incident 1 — No Drivers Available

**Injected:** `chaos?mode=noDrivers` + 20 ride requests

**What happened:**
- All 5 drivers taken offline simultaneously
- Every ride request returned 503 — "No drivers available"
- Surge multiplier jumped to 3x (maximum)
- RideMatchFailures alarm fired within 60 seconds
- SNS email received

**RED Analysis:**
- Rate: Normal — traffic script kept sending
- Errors: 100% — every ride request failed
- Duration: Low — errors fail fast, no driver search needed

**USE Analysis:**
- Utilization: CPU unaffected — logic failure not resource failure
- Saturation: DriverAvailability hit 0
- Errors: RideMatchFailures metric spiked to 20

**Root Cause:** All drivers set to offline. findAvailableDriver() returned null on every call.

**Fix:** `curl localhost:3000/chaos?mode=restoreDrivers`

**Long-term:** Keep buffer of standby drivers. Add alarm when availability drops below 2.

---

## Incident 2 — CPU Spike

**Injected:** 20 parallel `chaos?mode=cpu&duration=5000` requests

**What happened:**
- CPU climbed from 0.8% to 20.6%
- Request latency jumped from 1ms to 265ms on /rides/request
- CPU alarm did NOT fire — peak stayed below 70% threshold
- Latency was the real signal here

**RED Analysis:**
- Rate: Normal
- Errors: Zero — CPU stress does not cause 500s directly
- Duration: Latency spiked 265x from 1ms to 265ms

**USE Analysis:**
- Utilization: CPU peaked at 20.6%
- Saturation: Node.js event loop queuing requests
- Errors: None

**Root Cause:** 20 parallel CPU-bound requests competed for single vCPU. Node.js single-threaded event loop queued incoming requests causing latency spike.

**Key insight:** CPU percentage was misleading. Latency caught what CPU missed.

**Fix:** Kill chaos requests. Restart app if needed.

**Long-term:** ASG + ALB to auto-scale under load. Lower CPU alarm threshold to 40%.

---

## Incident 3 — Error Spike

**Injected:** 50 x `chaos?mode=error` with 0.2s intervals

**What happened:**
- 50 consecutive 500 errors returned
- RideMatchFailures alarm fired
- SNS email received
- Logs Insights showed 1,535 ERROR records matched
- Latency stayed LOW — errors fail immediately

**RED Analysis:**
- Rate: Normal
- Errors: 100% on chaos endpoint
- Duration: Low — errors return instantly

**USE Analysis:**
- Utilization: CPU and memory unaffected
- Saturation: None
- Errors: 1,535 ERROR log entries

**Root Cause:** Chaos endpoint bypassing normal logic and returning 500 directly. Pure application error, no resource pressure.

**Key insight:** Error spike + low latency = application logic failure (not resource exhaustion).

**Fix:** Errors stopped when loop completed. No manual intervention needed.

**Long-term:** ASG + ALB — auto-replace unhealthy instances. Add retry logic.

---

## Incident 4 — Multi-Factor Cascading Failure

**Injected:** noDrivers + latency + errors simultaneously

**What happened:**
- Surge Pressure jumped to 2x immediately
- Latency zigzagging between 1ms and 205ms
- RideMatchFailures spiking
- Cancellation rate climbing to 12.8%
- Dashboard showed 5 drivers — actual was 1 (CloudWatch lag)
- CriticalIncident composite alarm fired

**RED Analysis:**
- Rate: Normal — app stayed reachable
- Errors: HIGH — match failures + chaos errors simultaneously
- Duration: Zigzagging 1-205ms — event loop contention

**USE Analysis:**
- Utilization: CPU 20.6%
- Saturation: Driver pool down to 1 of 5 — 80% supply reduction
- Errors: Multiple sources made root cause harder to isolate

**Root Cause:** Three simultaneous failures created cascading incident. No single metric revealed the full picture — required correlating surge + latency + errors together.

**Key insight:** Dashboard lag showed 5 drivers but actual was 1. Surge gauge was more reliable — jumped to 2x immediately. Always cross-reference multiple signals.

**Fix:** `curl localhost:3000/chaos?mode=restoreDrivers`

**Long-term:** ASG + ALB for auto-recovery. Smarter Lambda that checks active trip count before restoring drivers.

---

## Failure Signatures

| Signal | Incident 1 | Incident 2 | Incident 3 | Incident 4 |
|--------|-----------|-----------|-----------|-----------|
| Latency | Low | HIGH | Low | Zigzagging |
| Errors | HIGH | Zero | HIGH | HIGH |
| CPU | Normal | Elevated | Normal | Elevated |
| Drivers | ZERO | Normal | Normal | LOW (1/5) |
| Surge | 3x | Normal | Normal | 2x |

Each failure type has a unique fingerprint. Correlating all signals together is what enables fast diagnosis.

Known Limitations
1. Lambda Cannot Distinguish Driver States
The auto-remediation Lambda restores drivers whenever the NoDriversAvailable
alarm fires. But DriverAvailability = 0 has two very different causes:

All drivers on active trips — normal high demand, do NOT restore
Drivers crashed or disconnected — real failure, restore needed

The Lambda cannot tell the difference. It blindly calls restoreDrivers in
both cases, which could mark drivers as available while still on a trip,
potentially causing double-booking.
Production fix: check active trip count before restoring:

If active_trips == 0 AND available_drivers == 0 -> real failure, restore
If active_trips > 0 AND available_drivers == 0 -> just busy, do nothing

2. Dashboard Lag Can Mislead
CloudWatch Number widgets have a 1-2 minute data lag. During Incident 4,
Drivers Online showed 5 while actual availability was 1. Always verify
critical metrics with a direct API call during an active incident:
bashcurl http://localhost:3000/drivers/available
Never rely on a single dashboard widget alone.
3. Static Alarm Thresholds
All 7 alarms use fixed thresholds set based on known t3.micro behavior,
not derived from actual baseline data. In production, anomaly detection
would set dynamic thresholds based on historical patterns — reducing
both false alarms and missed incidents.
4. Single Instance — No Redundancy
The entire app runs on one EC2 t3.micro. If the instance fails, the
service goes completely down with no failover. An Auto Scaling Group
with an Application Load Balancer would provide automatic failover
and horizontal scaling.
5. Lambda Triggered by All Alarms — Not Just NoDrivers
The Lambda is connected to the SNS topic which receives messages from
ALL 7 alarms — not just NoDriversAvailable. This means if HighCPU or
HighLatency fires, the Lambda also runs and calls restoreDrivers — even
though restoring drivers has nothing to do with fixing a CPU or latency problem.
Production fix: read the alarm name from the SNS message payload and
only take action when the correct alarm fired:
pythonalarm_name = event['Records'][0]['Sns']['Message']
if 'NoDriversAvailable' in alarm_name:
    restore_drivers()
6. Lambda Has No Retry or Error Handling
If the EC2 instance is down or unreachable when the Lambda fires, the
HTTP call to restoreDrivers will fail silently. The Lambda returns a 500
but there is no retry logic and no fallback notification.
Production fix: add retry with exponential backoff and send a separate
SNS alert if the remediation itself fails.
7. Lambda Uses HTTP Not HTTPS
The Lambda calls the app over plain HTTP on port 3000. This means the
remediation traffic is unencrypted. In production the app should be
behind an ALB with HTTPS and the Lambda should call the ALB endpoint.