# Alerting

## Overview
7 CloudWatch alarms provisioned via Terraform → SNS topic → Email + Lambda.

```
Alarm fires → SNS (observability-alerts) → Email notification
                                          → Lambda auto-remediation
```

SNS Topic ARN: `arn:aws:sns:us-east-1:845587649055:observability-alerts`

---

## Alarms

| Alarm | Threshold | Severity | Why |
|-------|-----------|----------|-----|
| UberClone-HighLatency-Warning | RequestLatency > 500ms for 2 min | WARNING | Users start noticing slowness |
| UberClone-HighLatency-Critical | RequestLatency > 2000ms | CRITICAL | Users abandon app — revenue loss |
| UberClone-RideMatchFailures | RideMatchFailures > 5 in 5 min | CRITICAL | Riders turned away, zero revenue |
| UberClone-HighCPU | CPUUtilization > 70% for 3 min | WARNING | Event loop queuing on t2.micro |
| UberClone-NoDriversAvailable | DriverAvailability < 1 | CRITICAL | Zero drivers = 100% failure rate |
| UberClone-CriticalIncident | HighLatency AND RideMatchFailures both in ALARM | COMPOSITE | Two signals together = real incident |
| UberClone-BillingAlert | EstimatedCharges > $10 | FINOPS | Catches unexpected AWS spend |

---

## Threshold Rationale

- **500ms warning** — research shows users perceive slowness above this
- **2000ms critical** — bounce rates increase significantly above 2 seconds
- **5 match failures** — allows brief transient spikes, catches sustained problems
- **70% CPU** — Node.js event loop starts queuing requests above this on t3.micro
- **DriverAvailability < 1** — zero drivers means every ride request fails
- **Composite alarm** — reduces false alarms, one signal alone can be a blip
- **$10 billing** — low threshold to catch unexpected spend early

---

## Auto-Remediation Lambda

**Function:** UberClone-AutoRemediation  
**Trigger:** SNS topic observability-alerts  
**Action:** Calls `/chaos?mode=restoreDrivers` when alarm fires  
**Result:** Drivers restored automatically in ~407ms — zero human intervention

**Limitation:** Lambda cannot distinguish between drivers being offline due to
a bug versus all being on active trips. In production, add active trip count
check before restoring.

---

## Response Procedures

### High Latency
```bash
# Check for chaos injection
grep "Chaos" ~/app/app.log | tail -5
# Check CPU
top
# Restart if needed
pkill -f "node app.js" && cd ~/app && node app.js &
```

### No Drivers
```bash
curl "http://localhost:3000/chaos?mode=restoreDrivers"
curl http://localhost:3000/drivers/available
```

### High CPU
```bash
top
pkill -f "node app.js" && cd ~/app && node app.js &
```

### Billing Alert
```bash
# Check AWS Cost Explorer for unexpected charges
# Review EC2, CloudWatch, Lambda usage
```