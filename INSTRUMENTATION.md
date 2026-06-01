# Instrumentation

## Logging

All logs are written as single-line JSON to app.log and shipped to CloudWatch via the CloudWatch Agent.

Every log entry includes: timestamp, level (INFO/WARN/ERROR), message, correlationId, and relevant context fields.

**Correlation IDs** — every HTTP request gets a unique UUID attached. All log lines from that request share the same ID so you can trace the full lifecycle in Logs Insights.

**Example log entry:**
```json
{
  "timestamp": "2026-05-28T09:00:00Z",
  "level": "INFO",
  "message": "Ride matched successfully",
  "correlationId": "abc-123",
  "rideId": "ride-456",
  "driverId": "driver-001",
  "matchTimeMs": 44,
  "estimatedFare": 12.79
}
```

## Custom Metrics

All published to CloudWatch namespace: **UberCloneApp**

### Technical Metrics
| Metric | Unit | Description |
|--------|------|-------------|
| RequestLatency | Milliseconds | API response time per endpoint (p99) |
| MatchTimeMs | Milliseconds | Time to find an available driver |

### Business Metrics
| Metric | Unit | Description |
|--------|------|-------------|
| RidesRequested | Count | Demand signal — drop means app unreachable |
| RidesCompleted | Count | Primary success metric |
| RidesCancelled | Count | Rider frustration indicator |
| RideMatchFailures | Count | Critical — riders being turned away |
| FareRevenue | None | Direct revenue per ride |
| SurgeMultiplier | Count | Pricing pressure 1x to 3x |
| DriverAvailability | Count | Zero means 100% failure rate |
| CancellationRate | Percent | Percentage of rides cancelled |

### Log-Driven Metrics (metric filters)
| Metric | Source pattern | Description |
|--------|---------------|-------------|
| LogDrivenErrors | level = "ERROR" | Auto-counted from error log lines |
| LogDrivenNoDrivers | "No drivers available" | Auto-counted from no-driver log lines |