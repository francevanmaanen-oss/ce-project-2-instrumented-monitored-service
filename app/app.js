const express = require('express');
const { v4: uuidv4 } = require('uuid');
const AWS = require('aws-sdk');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const cloudwatch = new AWS.CloudWatch({ region: process.env.AWS_REGION || 'us-east-1' });

app.use(express.json());

// ─── Log file stream (CloudWatch Agent reads this file) ───────────────────────
const logStream = fs.createWriteStream('/home/ec2-user/app/app.log', { flags: 'a' });

// ─── Structured JSON Logger ───────────────────────────────────────────────────
function log(level, message, extra = {}) {
  const entry = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    message,
    ...extra,
  });
  console.log(entry);
  logStream.write(entry + '\n');
}

// ─── CloudWatch Metric Publisher ──────────────────────────────────────────────
async function publishMetric(metricName, value, unit = 'Count', dimensions = []) {
  const params = {
    Namespace: 'UberCloneApp',
    MetricData: [{
      MetricName: metricName,
      Value: value,
      Unit: unit,
      Timestamp: new Date(),
      Dimensions: dimensions,
    }],
  };
  try {
    await cloudwatch.putMetricData(params).promise();
  } catch (err) {
    log('WARN', 'Failed to publish metric', { metricName, error: err.message });
  }
}

// ─── Correlation ID Middleware ─────────────────────────────────────────────────
app.use((req, res, next) => {
  req.correlationId = req.headers['x-correlation-id'] || uuidv4();
  res.setHeader('x-correlation-id', req.correlationId);
  next();
});

// ─── Request Logger Middleware ─────────────────────────────────────────────────
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', async () => {
    const duration = Date.now() - start;
    const level = res.statusCode >= 500 ? 'ERROR' : res.statusCode >= 400 ? 'WARN' : 'INFO';
    log(level, 'HTTP request completed', {
      correlationId: req.correlationId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: duration,
    });
    await publishMetric('RequestLatency', duration, 'Milliseconds', [
      { Name: 'Path', Value: req.path },
    ]);
  });
  next();
});

// ─── In-memory state ──────────────────────────────────────────────────────────
const rides = {};
const drivers = {};

// Seed 5 drivers on startup
['driver-001', 'driver-002', 'driver-003', 'driver-004', 'driver-005'].forEach(id => {
  drivers[id] = { driverId: id, status: 'available', location: 'downtown', ridesCompleted: 0 };
});

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getSurgeMultiplier() {
  const available = Object.values(drivers).filter(d => d.status === 'available').length;
  const total = Object.keys(drivers).length;
  if (total === 0) return 3.0;
  const ratio = available / total;
  if (ratio < 0.2) return 3.0;
  if (ratio < 0.4) return 2.0;
  if (ratio < 0.6) return 1.5;
  return 1.0;
}

function findAvailableDriver() {
  return Object.values(drivers).find(d => d.status === 'available') || null;
}

// ─── Counters ─────────────────────────────────────────────────────────────────
let totalRidesRequested = 0;
let totalRidesCompleted = 0;
let totalRidesCancelled = 0;
let totalRevenue = 0;
let totalMatchFailures = 0;

// ═══════════════════════════════════════════════════════════════════════════════
// ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

app.get('/health', (req, res) => {
  const availableDrivers = Object.values(drivers).filter(d => d.status === 'available').length;
  log('INFO', 'Health check', { correlationId: req.correlationId, availableDrivers });
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    availableDrivers,
    totalDrivers: Object.keys(drivers).length,
  });
});

app.get('/', (req, res) => {
  log('INFO', 'Homepage visited', { correlationId: req.correlationId });
  res.json({
    app: 'UberClone Ride Hailing',
    version: '1.0.0',
    correlationId: req.correlationId,
  });
});

app.get('/surge', async (req, res) => {
  const multiplier = getSurgeMultiplier();
  const availableDrivers = Object.values(drivers).filter(d => d.status === 'available').length;
  await publishMetric('SurgeMultiplier', multiplier);
  await publishMetric('DriverAvailability', availableDrivers);
  log('INFO', 'Surge pricing checked', { correlationId: req.correlationId, surgeMultiplier: multiplier, availableDrivers });
  res.json({ surgeMultiplier: multiplier, availableDrivers, message: multiplier > 1 ? 'Surge pricing active' : 'Normal pricing' });
});

app.get('/drivers/available', async (req, res) => {
  const available = Object.values(drivers).filter(d => d.status === 'available');
  await publishMetric('DriverAvailability', available.length);
  log('INFO', 'Available drivers checked', { correlationId: req.correlationId, count: available.length });
  res.json({ availableDrivers: available.length, drivers: available });
});

app.post('/drivers/register', async (req, res) => {
  const { location = 'downtown' } = req.body;
  const driverId = uuidv4();
  drivers[driverId] = { driverId, status: 'available', location, ridesCompleted: 0 };
  const totalDrivers = Object.keys(drivers).length;
  await publishMetric('DriversOnline', totalDrivers);
  log('INFO', 'Driver went online', { correlationId: req.correlationId, driverId, location, totalDrivers });
  res.status(201).json({ driverId, status: 'available', message: 'Driver is now online' });
});

app.post('/rides/request', async (req, res) => {
  const { pickup = 'Location A', dropoff = 'Location B', riderId = uuidv4() } = req.body;
  const matchStart = Date.now();

  totalRidesRequested++;
  await publishMetric('RidesRequested', 1);
  await publishMetric('TotalRidesRequested', totalRidesRequested);

  log('INFO', 'Ride requested', { correlationId: req.correlationId, riderId, pickup, dropoff });

  const driver = findAvailableDriver();

  if (!driver) {
    totalMatchFailures++;
    await publishMetric('RideMatchFailures', 1);
    await publishMetric('TotalMatchFailures', totalMatchFailures);
    log('WARN', 'No drivers available', { correlationId: req.correlationId, riderId, totalMatchFailures });
    return res.status(503).json({
      error: 'No drivers available. Please try again shortly.',
      surgeMultiplier: getSurgeMultiplier(),
      correlationId: req.correlationId,
    });
  }

  const rideId = uuidv4();
  const surgeMultiplier = getSurgeMultiplier();
  const baseFare = parseFloat((Math.random() * 15 + 5).toFixed(2));
  const estimatedFare = parseFloat((baseFare * surgeMultiplier).toFixed(2));
  const matchTimeMs = Date.now() - matchStart;

  driver.status = 'on_trip';

  rides[rideId] = {
    rideId, riderId, driverId: driver.driverId, pickup, dropoff,
    status: 'matched', surgeMultiplier, estimatedFare,
    requestedAt: new Date().toISOString(),
    matchedAt: new Date().toISOString(),
  };

  await publishMetric('MatchTimeMs', matchTimeMs, 'Milliseconds');
  await publishMetric('DriverAvailability', Object.values(drivers).filter(d => d.status === 'available').length);

  log('INFO', 'Ride matched successfully', {
    correlationId: req.correlationId, rideId, riderId,
    driverId: driver.driverId, matchTimeMs, surgeMultiplier, estimatedFare,
  });

  res.status(201).json({ rideId, driverId: driver.driverId, status: 'matched', estimatedFare, surgeMultiplier, matchTimeMs, correlationId: req.correlationId });
});

app.post('/rides/:id/accept', async (req, res) => {
  const ride = rides[req.params.id];
  if (!ride) {
    log('WARN', 'Ride not found for accept', { correlationId: req.correlationId, rideId: req.params.id });
    return res.status(404).json({ error: 'Ride not found', correlationId: req.correlationId });
  }
  ride.status = 'in_progress';
  ride.acceptedAt = new Date().toISOString();
  log('INFO', 'Ride accepted', { correlationId: req.correlationId, rideId: ride.rideId, driverId: ride.driverId });
  res.json({ rideId: ride.rideId, status: 'in_progress', correlationId: req.correlationId });
});

app.post('/rides/:id/cancel', async (req, res) => {
  const ride = rides[req.params.id];
  if (!ride) {
    log('WARN', 'Ride not found for cancel', { correlationId: req.correlationId, rideId: req.params.id });
    return res.status(404).json({ error: 'Ride not found', correlationId: req.correlationId });
  }

  const { cancelledBy = 'rider' } = req.body;
  if (drivers[ride.driverId]) drivers[ride.driverId].status = 'available';

  ride.status = 'cancelled';
  ride.cancelledAt = new Date().toISOString();
  ride.cancelledBy = cancelledBy;

  totalRidesCancelled++;
  const cancellationRate = totalRidesRequested > 0
    ? parseFloat(((totalRidesCancelled / totalRidesRequested) * 100).toFixed(2)) : 0;

  await publishMetric('RidesCancelled', 1);
  await publishMetric('CancellationRate', cancellationRate, 'Percent');
  await publishMetric('DriverAvailability', Object.values(drivers).filter(d => d.status === 'available').length);

  log('WARN', 'Ride cancelled', { correlationId: req.correlationId, rideId: ride.rideId, cancelledBy, cancellationRate });
  res.json({ rideId: ride.rideId, status: 'cancelled', cancelledBy, cancellationRate, correlationId: req.correlationId });
});

app.post('/rides/:id/complete', async (req, res) => {
  const ride = rides[req.params.id];
  if (!ride) {
    log('WARN', 'Ride not found for complete', { correlationId: req.correlationId, rideId: req.params.id });
    return res.status(404).json({ error: 'Ride not found', correlationId: req.correlationId });
  }

  const distanceKm = parseFloat((Math.random() * 20 + 1).toFixed(1));
  const finalFare = parseFloat((ride.estimatedFare * (0.9 + Math.random() * 0.2)).toFixed(2));
  const durationMin = Math.floor(distanceKm * 3 + Math.random() * 5);

  if (drivers[ride.driverId]) {
    drivers[ride.driverId].status = 'available';
    drivers[ride.driverId].ridesCompleted++;
  }

  ride.status = 'completed';
  ride.completedAt = new Date().toISOString();
  ride.finalFare = finalFare;
  ride.distanceKm = distanceKm;
  ride.durationMin = durationMin;

  totalRidesCompleted++;
  totalRevenue = parseFloat((totalRevenue + finalFare).toFixed(2));

  await publishMetric('RidesCompleted', 1);
  await publishMetric('TotalRidesCompleted', totalRidesCompleted);
  await publishMetric('FareRevenue', finalFare, 'None');
  await publishMetric('TotalRevenue', totalRevenue, 'None');
  await publishMetric('RideDurationMinutes', durationMin);
  await publishMetric('DriverAvailability', Object.values(drivers).filter(d => d.status === 'available').length);

  log('INFO', 'Ride completed', {
    correlationId: req.correlationId, rideId: ride.rideId,
    driverId: ride.driverId, finalFare, distanceKm, durationMin, totalRevenue,
  });

  res.json({ rideId: ride.rideId, status: 'completed', finalFare, distanceKm, durationMin, totalRevenue, correlationId: req.correlationId });
});

app.get('/rides/:id', (req, res) => {
  const ride = rides[req.params.id];
  if (!ride) {
    log('WARN', 'Ride not found', { correlationId: req.correlationId, rideId: req.params.id });
    return res.status(404).json({ error: 'Ride not found', correlationId: req.correlationId });
  }
  log('INFO', 'Ride status checked', { correlationId: req.correlationId, rideId: ride.rideId, status: ride.status });
  res.json({ ...ride, correlationId: req.correlationId });
});

// ═══════════════════════════════════════════════════════════════════════════════
// CHAOS ENDPOINT — Day 2 failure injection
// ═══════════════════════════════════════════════════════════════════════════════
app.get('/chaos', async (req, res) => {
  const mode = req.query.mode || 'error';

  if (mode === 'latency') {
    const delay = parseInt(req.query.delay || '4000');
    log('WARN', 'Chaos: injecting latency', { correlationId: req.correlationId, delayMs: delay });
    await new Promise(resolve => setTimeout(resolve, delay));
    return res.json({ message: `Delayed ${delay}ms`, correlationId: req.correlationId });
  }

  if (mode === 'error') {
    await publishMetric('RideMatchFailures', 1);
    log('ERROR', 'Chaos: simulating ride matching failure', { correlationId: req.correlationId });
    return res.status(500).json({ error: 'Ride matching service unavailable', correlationId: req.correlationId });
  }

  if (mode === 'cpu') {
    const duration = parseInt(req.query.duration || '5000');
    log('WARN', 'Chaos: injecting CPU spike', { correlationId: req.correlationId, durationMs: duration });
    const end = Date.now() + duration;
    while (Date.now() < end) { Math.sqrt(Math.random()); }
    return res.json({ message: `CPU stressed for ${duration}ms`, correlationId: req.correlationId });
  }

  if (mode === 'noDrivers') {
    Object.values(drivers).forEach(d => { d.status = 'offline'; });
    await publishMetric('DriverAvailability', 0);
    log('WARN', 'Chaos: all drivers taken offline', { correlationId: req.correlationId });
    return res.json({ message: 'All drivers offline. Request rides to see failures.', correlationId: req.correlationId });
  }

  if (mode === 'restoreDrivers') {
    Object.values(drivers).forEach(d => { d.status = 'available'; });
    await publishMetric('DriverAvailability', Object.keys(drivers).length);
    log('INFO', 'Chaos: drivers restored', { correlationId: req.correlationId });
    return res.json({ message: 'All drivers back online', correlationId: req.correlationId });
  }

  res.status(400).json({ error: 'Unknown mode. Use: error | latency | cpu | noDrivers | restoreDrivers' });
});

// ─── Export app (server.js handles the listen call) ──────────────────────────
module.exports = app;