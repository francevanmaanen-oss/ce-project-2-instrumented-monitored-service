# main.tf — CloudWatch Alarms and SNS for UberClone
# Usage:
#   terraform init
#   terraform plan
#   terraform apply

# ─── Variables ────────────────────────────────────────────────────────────────
variable "email" {
  description = "Email address to receive alarm notifications"
  type        = string
}

variable "region" {
  description = "AWS region"
  type        = string
  default     = "us-east-1"
}

variable "instance_id" {
  description = "EC2 instance ID running the UberClone app"
  type        = string
}

# ─── Provider ─────────────────────────────────────────────────────────────────
provider "aws" {
  region = var.region
}

# ─── SNS Topic ────────────────────────────────────────────────────────────────
resource "aws_sns_topic" "alerts" {
  name = "observability-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.email
}

# ─── Alarm 1: High Latency Warning ────────────────────────────────────────────
# Triggers when ride request latency exceeds 500ms for 2 consecutive minutes.
# 500ms is the threshold where users begin to perceive slowness.
# Warning level gives time to investigate before it becomes critical.
resource "aws_cloudwatch_metric_alarm" "high_latency_warning" {
  alarm_name          = "UberClone-HighLatency-Warning"
  alarm_description   = "Ride request latency exceeded 500ms — investigate immediately"
  namespace           = "UberCloneApp"
  metric_name         = "RequestLatency"
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 2
  threshold           = 500
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    Path = "/rides/request"
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# ─── Alarm 2: High Latency Critical ──────────────────────────────────────────
# Triggers when latency exceeds 2000ms for even 1 data point.
# At 2 seconds users abandon the app entirely — revenue loss is immediate.
# Single data point because this needs instant response, no grace period.
resource "aws_cloudwatch_metric_alarm" "high_latency_critical" {
  alarm_name          = "UberClone-HighLatency-Critical"
  alarm_description   = "CRITICAL: Ride request latency exceeded 2000ms — immediate action required"
  namespace           = "UberCloneApp"
  metric_name         = "RequestLatency"
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 1
  threshold           = 2000
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    Path = "/rides/request"
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# ─── Alarm 3: Ride Match Failures ─────────────────────────────────────────────
# Triggers when more than 5 ride match failures occur in 5 minutes.
# Any match failures mean riders are being turned away with zero revenue.
# Threshold of 5 avoids false alarms from brief transient spikes.
resource "aws_cloudwatch_metric_alarm" "ride_match_failures" {
  alarm_name          = "UberClone-RideMatchFailures"
  alarm_description   = "Riders cannot be matched with drivers — check driver availability"
  namespace           = "UberCloneApp"
  metric_name         = "RideMatchFailures"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# ─── Alarm 4: High CPU Utilization ───────────────────────────────────────────
# Triggers when EC2 CPU exceeds 70% for 3 consecutive minutes.
# Above 70% on t2.micro the Node.js event loop starts queuing requests.
# 3 data points avoids false alarms from brief CPU spikes.
resource "aws_cloudwatch_metric_alarm" "high_cpu" {
  alarm_name          = "UberClone-HighCPU"
  alarm_description   = "EC2 CPU above 70% — check for chaos injection or traffic spike"
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 3
  threshold           = 70
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    InstanceId = var.instance_id
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# ─── Alarm 5: No Drivers Available ───────────────────────────────────────────
# Triggers when driver availability drops to zero.
# Zero drivers = 100% ride failure rate = complete service outage.
# This is the most critical business alarm — every request will fail.
resource "aws_cloudwatch_metric_alarm" "no_drivers" {
  alarm_name          = "UberClone-NoDriversAvailable"
  alarm_description   = "CRITICAL: Zero drivers available — all ride requests will fail"
  namespace           = "UberCloneApp"
  metric_name         = "DriverAvailability"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# ─── Outputs ──────────────────────────────────────────────────────────────────
output "sns_topic_arn" {
  description = "ARN of the SNS alerts topic"
  value       = aws_sns_topic.alerts.arn
}

output "alarms_created" {
  description = "List of all alarms created"
  value = [
    aws_cloudwatch_metric_alarm.high_latency_warning.alarm_name,
    aws_cloudwatch_metric_alarm.high_latency_critical.alarm_name,
    aws_cloudwatch_metric_alarm.ride_match_failures.alarm_name,
    aws_cloudwatch_metric_alarm.high_cpu.alarm_name,
    aws_cloudwatch_metric_alarm.no_drivers.alarm_name,
    aws_cloudwatch_metric_alarm.billing.alarm_name,
    aws_cloudwatch_composite_alarm.critical_incident.alarm_name,
  ]
}

# ─── Composite Alarm ──────────────────────────────────────────────────────────
# Fires only when BOTH high latency AND ride match failures occur simultaneously
# This combination means a real incident — not just a brief spike in one metric
resource "aws_cloudwatch_composite_alarm" "critical_incident" {
  alarm_name        = "UberClone-CriticalIncident"
  alarm_description = "CRITICAL: High latency AND match failures simultaneously — real incident in progress"

  alarm_rule = "ALARM(\"UberClone-HighLatency-Warning\") AND ALARM(\"UberClone-RideMatchFailures\")"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# ─── Billing Alarm ────────────────────────────────────────────────────────────
resource "aws_cloudwatch_metric_alarm" "billing" {
  alarm_name          = "UberClone-BillingAlert"
  alarm_description   = "Estimated AWS charges exceeded $10"
  namespace           = "AWS/Billing"
  metric_name         = "EstimatedCharges"
  statistic           = "Maximum"
  period              = 86400
  evaluation_periods  = 1
  threshold           = 10
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    Currency = "USD"
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
}
