const app = require('./app');
const { initDB } = require('./db');
const { startAutoBotScheduler } = require('./services/autoBotEngine');
require('dotenv').config();

const port = process.env.PORT || 8080;

// Initialize Database Schemas (Idempotent CREATE TABLE IF NOT EXISTS)
initDB()
  .then(() => {
    console.log('✅ SuprO Database Schemas verified successfully.');
    if (process.env.DISABLE_IN_PROCESS_SCHEDULER !== 'true') {
      startAutoBotScheduler();
    } else {
      console.log('ℹ️ In-process scheduler disabled (handled by standalone worker.js).');
    }
  })
  .catch((err) => {
    console.error('❌ Error initializing database:', err);
  });

const server = app.listen(port, () => {
  console.log(`🚀 SuprO Modular Backend listening on port ${port} [Node ${process.version}]`);
});

// Keep-alive & header timeouts tuned above Cloudflare/Nginx proxy timeouts for low-latency connection reuse
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

// Graceful Shutdown Signals
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server gracefully');
  server.close(() => {
    console.log('HTTP server closed');
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT signal received: closing HTTP server gracefully');
  server.close(() => {
    console.log('HTTP server closed');
  });
});

module.exports = server;
