/**
 * server.js — Entry point for UberClone
 *
 * This file is the main entry point. It loads the Express app
 * from app.js and starts the HTTP server. Separating the entry
 * point from the app logic makes the code easier to test and
 * easier to deploy with process managers.
 */

const app = require('./app');
const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: 'INFO',
    message: 'UberClone server started',
    port: PORT,
    environment: process.env.NODE_ENV || 'development',
    node_version: process.version,
  }));
});

// ─── Graceful shutdown ────────────────────────────────────────────────────────
// Handles SIGTERM (sent by process managers, Docker, AWS) and SIGINT (Ctrl+C)
// Allows in-flight requests to complete before shutting down

process.on('SIGTERM', () => {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: 'INFO',
    message: 'SIGTERM received — shutting down gracefully',
  }));
  server.close(() => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'INFO',
      message: 'Server closed — process exiting',
    }));
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: 'INFO',
    message: 'SIGINT received — shutting down gracefully',
  }));
  server.close(() => {
    process.exit(0);
  });
});

// ─── Unhandled error catching ─────────────────────────────────────────────────
// Prevents the process from crashing silently on unhandled promise rejections

process.on('unhandledRejection', (reason, promise) => {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: 'ERROR',
    message: 'Unhandled promise rejection',
    reason: reason?.toString(),
  }));
});

process.on('uncaughtException', (error) => {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: 'ERROR',
    message: 'Uncaught exception — process will exit',
    error: error.message,
    stack: error.stack,
  }));
  process.exit(1);
});

module.exports = server;