# Runbook — UberClone Operational Guide

## Quick Reference — Alarm to Action

| Alarm | First Action |
|---|---|
| High Latency Warning | Check CPU → Check logs for slow requests |
| High Latency Critical | Restart app immediately → investigate after |
| Ride Match Failures | Check driver availability → restore drivers |
| High CPU | Check for chaos injection → kill if needed |
| Memory high | Check log file size → rotate logs |
| Disk filling | Rotate app.log immediately |

---

## How to SSH Into the Server

```bash
chmod 400 your-key.pem
ssh -i your-key.pem ec2-user@YOUR_EC2_PUBLIC_IP

# Find current IP:
# AWS Console → EC2 → Instances → Public IPv4 address
```

---

## How to Check App Health

```bash
# Quick health check
curl http://localhost:3000/health

# Expected healthy response:
# {"status":"healthy","availableDrivers":5,"totalDrivers":5,"uptime":...}

# If no response — app is down, go to "Restart the App" section
```

---

## How to Check What is Running

```bash
# See if node is running
ps aux | grep node

# See what is using port 3000
lsof -i :3000

# See live logs
tail -f ~/app/app.log

# See last 50 log lines
tail -50 ~/app/app.log
```

---

## Runbook 1 — High Request Latency

### Symptoms
- Hailing Speed widget showing lines above 500ms
- High Latency alarm firing
- Riders experiencing slow responses

### Step 1 — Check if chaos latency is injected
```bash
# Look for chaos in recent logs
grep "Chaos: injecting latency" ~/app/app.log | tail -5

# If found — latency was deliberately injected
# It will resolve itself after the delay period ends
# Or restart the app to clear it (see Restart section)
```

### Step 2 — Check CPU
```bash
top
# Press Q to exit

# If CPU is above 80% — go to Runbook 4 (High CPU)
```

### Step 3 — Check for slow requests in Logs Insights
```
CloudWatch → Log Insights → select uberclone-demo

fields @timestamp, path, durationMs, correlationId
| filter durationMs > 500
| sort durationMs desc
| limit 20
```

### Step 4 — Restart the app if unresolved
```bash
# See Restart the App section below
```

### Resolution Criteria
Latency returns below 200ms on the dashboard.

---

## Runbook 2 — Ride Match Failures

### Symptoms
- Stranded Riders widget showing values above zero
- Ride Match Failures alarm firing
- All ride requests returning 503 errors

### Step 1 — Check driver availability immediately
```bash
curl http://localhost:3000/drivers/available
# If availableDrivers = 0 → go to Step 2
# If availableDrivers > 0 → go to Step 3
```

### Step 2 — Restore drivers if all offline
```bash
# Restore all drivers (reverses chaos noDrivers injection)
curl "http://localhost:3000/chaos?mode=restoreDrivers"

# Verify drivers are back
curl http://localhost:3000/drivers/available
# Expected: {"availableDrivers":5,...}
```

### Step 3 — Register additional drivers if needed
```bash
for i in {1..5}; do
  curl -X POST http://localhost:3000/drivers/register \
    -H "Content-Type: application/json" \
    -d '{"location":"downtown"}'
done
```

### Step 4 — Verify rides are matching again
```bash
curl -X POST http://localhost:3000/rides/request \
  -H "Content-Type: application/json" \
  -d '{"pickup":"Airport","dropoff":"Downtown"}'
# Expected: {"status":"matched",...}
```

### Resolution Criteria
Stranded Riders widget returns to zero. Ride requests returning 201 status.

---

## Runbook 3 — Elevated Error Rate

### Symptoms
- High number of 500 responses in logs
- RideMatchFailures metric spiking
- ERROR level logs appearing frequently

### Step 1 — Check for chaos error injection
```bash
grep "Chaos: simulating" ~/app/app.log | tail -5
# If found — errors are being deliberately injected
```

### Step 2 — Find which endpoint is failing
```
CloudWatch → Log Insights → select uberclone-demo

fields @timestamp, path, statusCode, correlationId
| filter statusCode >= 500
| stats count() as errors by path
| sort errors desc
```

### Step 3 — Trace a failing request
```
# Copy a correlationId from the results above, then:

fields @timestamp, message, statusCode, durationMs
| filter correlationId = "PASTE-ID-HERE"
| sort @timestamp asc
```

### Step 4 — Restart app if errors are not from chaos
```bash
# See Restart the App section below
```

### Resolution Criteria
Error rate drops to near zero. No sustained ERROR logs appearing.

---

## Runbook 4 — High CPU Utilization

### Symptoms
- 💻 CPU widget above 70%
- High CPU alarm firing
- Latency also likely elevated

### Step 1 — Check for CPU chaos injection
```bash
grep "Chaos: injecting CPU" ~/app/app.log | tail -5
# If found — CPU stress was deliberately injected
# Wait for it to finish (default 5 seconds) or restart app
```

### Step 2 — Check what is using CPU
```bash
top
# Look for node process using high CPU %
# Press Q to exit
```

### Step 3 — Check for traffic spike
```bash
# Count requests in last minute from logs
grep "HTTP request completed" ~/app/app.log | \
  awk -F'"timestamp":"' '{print $2}' | \
  cut -c1-16 | sort | uniq -c | tail -5
```

### Step 4 — Restart app if CPU stays high
```bash
# See Restart the App section below
```

### Resolution Criteria
CPU returns below 50% on dashboard.

---

## Runbook 5 — Memory Growing

### Symptoms
- Memory widget trending upward over time
- Memory above 80%

### Step 1 — Check current memory
```bash
free -m
# Look at the "used" column under Mem row
```

### Step 2 — Check log file size
```bash
du -sh ~/app/app.log
# If file is very large (100MB+) it may be consuming memory
```

### Step 3 — Rotate the log file
```bash
# Keep last 10000 lines, discard the rest
tail -10000 ~/app/app.log > /tmp/app.log.tmp
mv /tmp/app.log.tmp ~/app/app.log

# Verify size reduced
du -sh ~/app/app.log
```

### Step 4 — Restart app to clear in-memory state
```bash
# The rides{} and drivers{} objects grow over time
# Restarting resets them to the initial 5 drivers
# See Restart the App section below
```

### Resolution Criteria
Memory usage drops below 60% and stops trending upward.

---

## Runbook 6 — Disk Filling Up

### Symptoms
- 💾 Disk widget above 70%
- App may stop logging
- CloudWatch Agent may stop shipping logs

### Step 1 — Check disk usage
```bash
df -h
# Look at the / (root) partition — check Use% column
```

### Step 2 — Find what is using disk
```bash
# Check log file size
du -sh ~/app/app.log

# Check node_modules size
du -sh ~/app/node_modules/

# Check overall home directory
du -sh ~/*
```

### Step 3 — Rotate the log file immediately
```bash
# Option A — Truncate log file completely
> ~/app/app.log

# Option B — Keep last 10000 lines
tail -10000 ~/app/app.log > /tmp/app.log.tmp
mv /tmp/app.log.tmp ~/app/app.log
```

### Step 4 — Verify disk freed up
```bash
df -h
# Use% should be lower now
```

### Resolution Criteria
Disk usage below 50%. Logs appearing in CloudWatch again.

---

## Restart the App

Use this procedure any time the app needs to be restarted:

```bash
# Step 1 — Find and stop the current process
kill $(ps aux | grep "node app" | grep -v grep | awk '{print $2}')

# If that doesn't work, force kill:
pkill -f "node app.js"

# Step 2 — Verify it stopped
ps aux | grep node
# Should show nothing (or only the grep itself)

# Step 3 — Start the app again
cd ~/app
node app.js &

# Step 4 — Verify it started
sleep 2
curl http://localhost:3000/health
# Expected: {"status":"healthy",...}
```

---

## Restart the CloudWatch Agent

```bash
sudo systemctl restart amazon-cloudwatch-agent

# Verify it is running
sudo systemctl status amazon-cloudwatch-agent
# Should show: active (running)
```

---

## Useful Log Queries (Logs Insights)

Navigate to: CloudWatch → Log Insights → select log group: `uberclone-demo`

### All errors and warnings in last 30 minutes
```
fields @timestamp, level, message, correlationId
| filter level = "ERROR" or level = "WARN"
| sort @timestamp desc
| limit 50
```

### Slowest requests
```
fields @timestamp, path, durationMs, correlationId
| filter durationMs > 500
| sort durationMs desc
| limit 20
```

### Ride failures over time
```
fields @timestamp, message
| filter message = "No drivers available"
| stats count() as failures by bin(5m)
```

### Error rate by endpoint
```
fields @timestamp, path, statusCode
| filter statusCode >= 500
| stats count() as errors by path
| sort errors desc
```

### Trace a single request end to end
```
fields @timestamp, message, rideId, driverId, durationMs
| filter correlationId = "PASTE-CORRELATION-ID-HERE"
| sort @timestamp asc
```

### Revenue per minute
```
fields @timestamp, finalFare
| filter message = "Ride completed"
| stats sum(finalFare) as revenue by bin(1m)
```