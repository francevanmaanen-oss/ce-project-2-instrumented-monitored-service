# Monitoring

## Dashboard

Name: **uberclone-dashboard**
Location: CloudWatch -> Dashboards -> uberclone-dashboard

## Widgets

| Widget | Metric | Type | Stat | Why |
|--------|--------|------|------|-----|
| Hailing Speed | RequestLatency | Line | p99 | Latency — p99 catches slow outliers averages hide |
| Ride Demand | RidesRequested | Line | Sum | Traffic rate — drop to zero means app unreachable |
| Stranded Riders | RideMatchFailures | Line | Sum | Error rate — any value means riders turned away |
| Drivers Online | DriverAvailability | Number | Maximum | Saturation — need current snapshot not a trend |
| Money Rolling In | FareRevenue | Stacked area | Sum | Revenue accumulating — flat line means no rides |
| Surge Pressure | SurgeMultiplier | Gauge (1-3) | Maximum | Pricing pressure — needle in red means driver shortage |
| Riders Bailing | CancellationRate | Line | Average | Already a percentage so average is appropriate |
| EC2 CPU | CPUUtilization | Line | Average | Infrastructure health |
| Memory Usage | mem_used_percent | Line | Average | Memory leak detection |
| Disk Usage | disk_used_percent | Line | Average | Full disk stops logging entirely |
| Correlation View | 3 metrics combined | Line | Mixed | Shows latency vs failures vs drivers together |

## Golden Signals Coverage

| Signal | Widget |
|--------|--------|
| Latency | Hailing Speed |
| Traffic | Ride Demand |
| Errors | Stranded Riders |
| Saturation | Drivers Online + Surge Pressure |

## Quick Troubleshooting

| Symptom | Check first | Check second |
|---------|-------------|--------------|
| Riders complaining of slowness | Hailing Speed | EC2 CPU |
| No rides completing | Stranded Riders | Drivers Online |
| Revenue flat | Money Rolling In | Ride Demand |
| High prices | Surge Pressure | Drivers Online |
| Logs stopped | Disk Usage | CPU |

## Useful Logs Insights Queries

**All errors:**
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

**Trace a single request:**
```
fields @timestamp, message, rideId, durationMs
| filter correlationId = "PASTE-ID-HERE"
| sort @timestamp asc
```