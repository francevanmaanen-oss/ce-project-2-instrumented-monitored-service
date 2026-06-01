# Deployment Guide

## Overview
This document covers everything needed to deploy the UberClone
observability app from scratch on AWS EC2.

---

## Prerequisites

### AWS Account Requirements
- AWS account with EC2 access
- Permissions to create IAM roles
- Permissions to create CloudWatch dashboards and alarms
- Permissions to create SNS topics

### Local Machine Requirements
- Terminal with SSH access
- Your EC2 key pair (.pem file)
- SCP or any file transfer tool

---

## Step 1 — Create IAM Role

The EC2 instance needs permission to publish metrics and logs to CloudWatch.

```
AWS Console → IAM → Roles → Create Role
  → Trusted entity type: AWS Service
  → Use case: EC2
  → Add permission: CloudWatchAgentServerPolicy
  → Role name: EC2-CloudWatch-Role
  → Create role
```

---

## Step 2 — Launch EC2 Instance

```
AWS Console → EC2 → Launch Instance

Settings:
  Name:           uberclone-demo
  AMI:            Amazon Linux 2023 (free tier eligible)
  Instance type:  t3.micro (free tier eligible)
  Key pair:       4key.pem
  
Security group (create new):
  Rule 1: SSH        port 22   → My IP
  Rule 2: Custom TCP port 3000 → Anywhere (0.0.0.0/0)

Advanced details:
  IAM instance profile: EC2-CloudWatch-Role

→ Launch instance
```

---

## Step 3 — Connect to EC2

```bash

# SSH into instance
ssh -i your-key.pem ec2-user@YOUR-IP

```

---

## Step 4 — Install Node.js

```bash
# Run inside SSH session
curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
sudo yum install -y nodejs

# Verify
node --version   # should show v18.x.x
npm --version    # should show 10.x.x
```

---

## Step 5 — Deploy Application Files

```bash
# Run on your LOCAL machine (not in SSH)
# Create app directory on EC2 first
ssh -i your-key.pem ec2-user@YOUR_EC2_IP "mkdir -p ~/app"

# Copy all app files
scp -i your-key.pem app.js package.json traffic.sh \
  ec2-user@YOUR_EC2_IP:~/app/
```

---

## Step 6 — Install Dependencies

```bash
# Back in SSH session
cd ~/app
npm install

# You will see deprecation warnings — these are safe to ignore
# The app will still work correctly
```

---

## Step 7 — Install CloudWatch Agent

```bash
# Install agent
sudo yum install -y amazon-cloudwatch-agent

# Create configuration file
sudo nano /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json
```

Paste this configuration:

```json
{
  "metrics": {
    "metrics_collected": {
      "mem": {
        "measurement": ["mem_used_percent"]
      },
      "disk": {
        "measurement": ["disk_used_percent"],
        "resources": ["/"]
      }
    }
  },
  "logs": {
    "logs_collected": {
      "files": {
        "collect_list": [
          {
            "file_path": "/home/ec2-user/app/app.log",
            "log_group_name": "uberclone-demo",
            "log_stream_name": "app-logs",
            "timestamp_format": "%Y-%m-%dT%H:%M:%S"
          }
        ]
      }
    }
  }
}
```

```bash
# Start the agent
sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config -m ec2 -s \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json

# Verify it is running
sudo systemctl status amazon-cloudwatch-agent
# Should show: active (running)
```

---

## Step 8 — Start the Application

```bash
cd ~/app

# Start in foreground (keep terminal open)
node app.js

```

---

## Step 9 — Verify Everything is Working

```bash
# Check app is responding
curl http://localhost:3000/health
# Expected: {"status":"healthy","availableDrivers":5,...}

# Check a ride request works
curl -X POST http://localhost:3000/rides/request \
  -H "Content-Type: application/json" \
  -d '{"pickup":"Airport","dropoff":"Downtown"}'
# Expected: {"rideId":"...","status":"matched","estimatedFare":...}

# Check logs are being written
tail -f ~/app/app.log
# Expected: JSON log entries appearing in real time
```

---

## Step 10 — Verify CloudWatch

```
Wait 2-3 minutes after starting the app, then check:

Logs:
AWS Console → CloudWatch → Log groups → uberclone-demo → app-logs
→ Should see JSON log entries

Metrics:
AWS Console → CloudWatch → Metrics → All metrics
→ Custom namespaces → UberCloneApp
→ Should see: RidesRequested, RidesCompleted, FareRevenue, etc.

Agent metrics:
AWS Console → CloudWatch → Metrics → All metrics
→ CWAgent
→ Should see: mem_used_percent, disk_used_percent
```

---

## Step 11 — Generate Traffic

```bash
# Open a second SSH terminal window
ssh -i your-key.pem ec2-user@YOUR_EC2_IP

# Run traffic simulator
cd ~/app
bash traffic.sh http://localhost:3000 5

# Expected output:
# [13:00:03] Completed 5 ride cycles
# [13:00:12] Completed 5 ride cycles
# ...
```

---

## Step 12 — Set Up Dashboard

```
AWS Console → CloudWatch → Dashboards → Create dashboard
Name: uberclone-dashboard

Add widgets (see dashboard-guide.md for full details):
  1. Hailing Speed     — RequestLatency, Line, p99
  2. Ride Demand       — RidesRequested, Line, Sum
  3. Stranded Riders   — RideMatchFailures, Line, Sum
  4. Drivers Online    — DriverAvailability, Number, Maximum
  5. Money Rolling In  — FareRevenue, Stacked area, Sum
  6. Surge Pressure    — SurgeMultiplier, Gauge, Maximum (range 1-3)
  7. Riders Bailing    — CancellationRate, Line, Average
  8. EC2 CPU           — CPUUtilization, Line, Average
  9. Memory Usage      — mem_used_percent, Line, Average
  10. Disk Usage       — disk_used_percent, Line, Average

→ Save dashboard
→ Take baseline screenshot (healthy state)
```

---

## Restarting After a Stop

If the EC2 instance is stopped and restarted:

```bash
# 1. Get new public IP from EC2 console (it changes on every start)
# 2. SSH in with new IP
ssh -i your-key.pem ec2-user@NEW_EC2_IP

# 3. Restart CloudWatch Agent
sudo systemctl start amazon-cloudwatch-agent

# 4. Restart the app
cd ~/app
node app.js &

# 5. Verify health
curl http://localhost:3000/health
```

---

## Troubleshooting

### App won't start
```bash
# Check if port 3000 is already in use
lsof -i :3000

# Kill existing process if needed
kill $(lsof -t -i:3000)

# Try starting again
node app.js &
```

### Metrics not appearing in CloudWatch
```bash
# Check IAM role is attached to EC2 instance
# AWS Console → EC2 → your instance → Security tab → IAM Role
# Should show: EC2-CloudWatch-Role

# Check agent is running
sudo systemctl status amazon-cloudwatch-agent

# Restart agent if needed
sudo systemctl restart amazon-cloudwatch-agent
```

### Logs not appearing in CloudWatch
```bash
# Check log file exists and has content
ls -la ~/app/app.log
tail ~/app/app.log

# Check agent config points to correct file path
cat /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json

# Restart agent
sudo systemctl restart amazon-cloudwatch-agent
```

### SSH connection refused
```bash
# Check security group has port 22 open to your IP
# AWS Console → EC2 → Security Groups → your group → Inbound rules
# If your IP changed, update the SSH rule
```