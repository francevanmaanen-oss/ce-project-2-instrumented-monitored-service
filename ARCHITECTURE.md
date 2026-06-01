# Architecture

## Components

| Component | Purpose |
|-----------|---------|
| EC2 t3.micro | Hosts the Node.js app |
| CloudWatch Agent | Ships logs and OS metrics (memory, disk) |
| CloudWatch Logs | Stores all JSON log entries |
| CloudWatch Metrics | Stores custom and infrastructure metrics |
| CloudWatch Dashboard | 10-widget monitoring interface |
| CloudWatch Alarms | 7 threshold-based alerts |
| SNS Topic | Delivers alarm notifications |
| Lambda | Auto-remediates NoDrivers alarm |
| Terraform | Provisions all alarms, SNS, Lambda trigger |

## Data Flow

Logs: App event -> log() -> app.log -> CloudWatch Agent -> CloudWatch Logs

Metrics: App event -> publishMetric() -> putMetricData API -> CloudWatch Metrics

Alerts: Metric breaches threshold -> Alarm -> SNS -> Email + Lambda

## Technology Choices

| Choice | Reason |
|--------|--------|
| JSON structured logs | Machine-readable, queryable in Logs Insights |
| Correlation IDs | Trace one request across multiple log lines |
| Business metrics | Connect technical health to revenue impact |
| Terraform | Reproducible, version controlled infrastructure |
| CloudWatch native | No extra cost, integrates directly with EC2 |

---


## System Architecture Diagram
```
Internet
    │
    │ HTTP requests
    ▼
┌─────────────────────────────────────────┐
│           AWS EC2 (t3.micro)            │
│           Amazon Linux 2023             │
│                                         │
│  ┌──────────────────────────────────┐  │
│  │     Node.js Express App          │  │
│  │     UberClone — port 3000        │  │
│  │                                  │  │
│  │  Business Logic:                 │  │
│  │  • Ride request & matching       │  │
│  │  • Driver availability tracking  │  │
│  │  • Surge pricing calculation     │  │
│  │  • Fare calculation              │  │
│  │                                  │  │
│  │  Instrumentation:                │  │
│  │  • Correlation ID middleware     │  │
│  │  • Request logger middleware     │  │
│  │  • publishMetric() on all events │  │
│  │  • Structured JSON log() calls   │  │
│  └──────────────┬───────────────────┘  │
│                 │                       │
│  ┌──────────────▼───────────────────┐  │
│  │  app.log (JSON per line)         │  │
│  │  /home/ec2-user/app/app.log      │  │
│  └──────────────┬───────────────────┘  │
│                 │                       │
│  ┌──────────────▼───────────────────┐  │
│  │  CloudWatch Agent                │  │
│  │  • Tails app.log → CW Logs       │  │
│  │  • Collects mem_used_percent     │  │
│  │  • Collects disk_used_percent    │  │
│  └──────────────┬───────────────────┘  │
└─────────────────┼───────────────────────┘
                  │
    ┌─────────────▼──────────────────────────────┐
    │              AWS CloudWatch                 │
    │                                             │
    │  Logs:                                      │
    │  └── Log Group: uberclone-demo              │
    │      └── Log Stream: app-logs               │
    │                                             │
    │  Metrics:                                   │
    │  ├── Namespace: UberCloneApp (custom)       │
    │  │   ├── RidesRequested                     │
    │  │   ├── RidesCompleted                     │
    │  │   ├── RidesCancelled                     │
    │  │   ├── RideMatchFailures                  │
    │  │   ├── FareRevenue                        │
    │  │   ├── SurgeMultiplier                    │
    │  │   ├── DriverAvailability                 │
    │  │   ├── CancellationRate                   │
    │  │   ├── MatchTimeMs                        │
    │  │   └── RequestLatency                     │
    │  ├── Namespace: AWS/EC2 (automatic)         │
    │  │   └── CPUUtilization                     │
    │  └── Namespace: CWAgent (agent)             │
    │      ├── mem_used_percent                   │
    │      └── disk_used_percent                  │
    │                                             │
    │  Dashboard: uberclone-dashboard             │
    │  Alarms → SNS Topic → Email                 │
    └─────────────────────────────────────────────┘
```

## Components and Their Purpose

| Component | Purpose |
|---|---|
| EC2 t3.micro | Hosts the Node.js application |
| Node.js + Express | Web framework handling HTTP requests |
| app.log | Persistent structured log file read by CloudWatch Agent |
| CloudWatch Agent | Ships logs and OS metrics (memory, disk) to CloudWatch |
| CloudWatch Logs | Stores and indexes all structured JSON log entries |
| CloudWatch Metrics | Stores all custom and infrastructure metrics |
| CloudWatch Dashboard | Visual monitoring interface for all metrics |
| CloudWatch Alarms | Threshold-based alerting on key metrics |
| SNS Topic | Notification delivery to email when alarms fire |

## Data Flow

### Log Flow
```
App event occurs
  → log() function called in app.js
  → JSON entry written to console + app.log
  → CloudWatch Agent reads app.log (every 5 seconds)
  → Entry shipped to CloudWatch Log Group: uberclone-demo
  → Available for querying in Logs Insights
```

### Metric Flow
```
App event occurs
  → publishMetric() function called in app.js
  → cloudwatch.putMetricData() API call made
  → Metric stored in CloudWatch under UberCloneApp namespace
  → Visible in dashboard within 1-2 minutes
  → Evaluated against alarm thresholds every 60 seconds
```

### Alert Flow
```
Metric breaches threshold
  → CloudWatch Alarm state changes to ALARM
  → Alarm action triggers SNS publish
  → SNS delivers email to subscribed address
  → On-call engineer receives notification
```

## Technology Choices

| Technology | Why Chosen |
|---|---|
| Node.js | Lightweight, non-blocking I/O — good for simulating concurrent ride requests |
| Express | Minimal web framework, easy to add middleware for logging and metrics |
| AWS CloudWatch | Native AWS observability — no extra cost or setup beyond IAM permissions |
| Structured JSON logs | Machine-readable, queryable in Logs Insights, industry standard |
| CloudWatch Agent | Official AWS tool for shipping logs and OS metrics from EC2 |
| SNS for alerts | Native AWS notification service, integrates directly with CloudWatch Alarms |