# UberClone — Instrumented & Monitored Cloud Service

A ride-hailing REST API built with Node.js on AWS EC2, instrumented with
full observability via CloudWatch.

## What It Does
Simulates Uber core operations — ride requesting, driver matching, surge
pricing, and fare calculation — with every action logged, measured, and monitored.

## Stack
- **App:** Node.js + Express on EC2 t3.micro
- **Logs:** Structured JSON → CloudWatch Logs via CloudWatch Agent
- **Metrics:** 9 custom metrics + 2 log-driven → CloudWatch (UberCloneApp namespace)
- **Dashboard:** 10 widgets covering Four Golden Signals
- **Alarms:** 7 CloudWatch alarms via Terraform
- **Alerts:** SNS → Email + Lambda auto-remediation

## Endpoints
| Method | Path | Description |
|--------|------|-------------|
| GET | /health | Health check |
| POST | /rides/request | Request a ride |
| POST | /rides/:id/accept | Driver accepts |
| POST | /rides/:id/complete | Complete ride |
| POST | /rides/:id/cancel | Cancel ride |
| GET | /drivers/available | List available drivers |
| POST | /drivers/register | Driver goes online |
| GET | /surge | Current surge multiplier |
| GET | /chaos | Inject failures (mode: error/latency/cpu/noDrivers/restoreDrivers) |

## How to Run
```bash
# On EC2
cd ~/app
node app.js &
bash traffic.sh http://localhost:3000 5
```

## Should Have Features Implemented
- Logs Insights saved queries (4 queries)
- Correlation analysis dashboard widget
- Composite alarm (CriticalIncident)
- Metric filters (LogDrivenErrors, LogDrivenNoDrivers)
- Auto-remediation Lambda (restores drivers automatically)
- Cost monitoring (BillingAlert at $10)

## Project Structure
```
app/          Node.js application code
config/       dashboard.json, alarms.json, cloudwatch-agent-config.json
docs/         All documentation
terraform/    Infrastructure as code (alarms, SNS, Lambda trigger)
evidence/     Screenshots from incidents and testing
```