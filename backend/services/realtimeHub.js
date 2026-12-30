/**
 * Lightweight Server-Sent Events (SSE) Pub/Sub Hub for SuprO by Aisology.
 * Works natively behind Cloudflare + Nginx HTTP/2 with zero extra npm dependencies.
 * Allows Web (EventSource) and Flutter (ApiClient stream) to receive instant live updates
 * for RideO dispatch, DriveO driver requests, MoneyO wallet ledger updates, and WA Inbox.
 */

const MAX_CLIENTS = 1000;
const HEARTBEAT_MS = 20000;

// Map<channelName, Set<res>>
const channelSubscribers = new Map();
const activeClients = new Set();

function parseChannels(raw) {
  if (!raw) return ['global'];
  const list = String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
  return list.length > 0 ? list : ['global'];
}

function subscribeSSE(req, res, explicitChannels = null) {
  if (activeClients.size >= MAX_CLIENTS) {
    return res.status(503).json({ status: 'error', error: 'Realtime stream capacity reached. Falling back to HTTP sync.' });
  }

  const channels = Array.isArray(explicitChannels) && explicitChannels.length > 0
    ? explicitChannels.map((s) => String(s).trim()).filter(Boolean)
    : parseChannels(req.query?.channels);

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  activeClients.add(res);
  for (const ch of channels) {
    if (!channelSubscribers.has(ch)) {
      channelSubscribers.set(ch, new Set());
    }
    channelSubscribers.get(ch).add(res);
  }

  try {
    res.write(`event: connected\ndata: ${JSON.stringify({ channels, ts: Date.now() })}\n\n`);
  } catch (_) {}

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch (_) {
      cleanup();
    }
  }, HEARTBEAT_MS);

  let cleaned = false;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    activeClients.delete(res);
    for (const ch of channels) {
      const set = channelSubscribers.get(ch);
      if (set) {
        set.delete(res);
        if (set.size === 0) {
          channelSubscribers.delete(ch);
        }
      }
    }
  }

  req.on('close', cleanup);
  req.on('aborted', cleanup);
  res.on('error', cleanup);
}

function publishEvent(channels, eventName, payload) {
  const list = Array.isArray(channels) ? channels : [channels];
  const targets = new Set();
  for (const ch of list) {
    if (!ch) continue;
    const set = channelSubscribers.get(ch);
    if (set) {
      for (const res of set) targets.add(res);
    }
  }
  if (targets.size === 0) return 0;

  const frame = `event: ${eventName}\ndata: ${JSON.stringify({ event: eventName, data: payload, ts: Date.now() })}\n\n`;
  let delivered = 0;
  for (const res of targets) {
    try {
      if (!res.writableEnded) {
        res.write(frame);
        delivered++;
      }
    } catch (_) {}
  }
  return delivered;
}

function getHubStats() {
  return {
    connected_clients: activeClients.size,
    active_channels: channelSubscribers.size,
  };
}

module.exports = {
  subscribeSSE,
  publishEvent,
  getHubStats,
};
