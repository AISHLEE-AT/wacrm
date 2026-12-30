const { initDB } = require('./db');
const { startAutoBotScheduler } = require('./services/autoBotEngine');
require('dotenv').config();

/**
 * Standalone background worker entrypoint for 10k-20k+ MAU scaling.
 * Run with DISABLE_IN_PROCESS_SCHEDULER=true on the HTTP API container so
 * scheduled WhatsApp pulses, reminders, and daily batches never block live HTTP traffic.
 */
initDB()
  .then(() => {
    console.log('✅ SuprO Background Worker DB verified.');
    const handle = startAutoBotScheduler();
    // Keep worker event loop alive even though scheduler unrefs by default for in-process mode
    if (handle && typeof handle.ref === 'function') {
      handle.ref();
    }
    const shutdown = () => {
      if (handle) clearInterval(handle);
      process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  })
  .catch((err) => {
    console.error('❌ Worker failed to initialize database:', err);
    process.exit(1);
  });
