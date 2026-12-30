const express = require('express');
const zlib = require('zlib');
const cors = require('cors');
const { createRateLimiter, securityHeadersMiddleware } = require('./middleware/rateLimit');
const { OFFICIAL_EMAILS } = require('./config/emails');

// Import Domain Routers
const authRoutes = require('./routes/auth');
const wacrmRoutes = require('./routes/wacrm');
const rideoRoutes = require('./routes/rideo');
const dealoRoutes = require('./routes/dealo');
const rentoRoutes = require('./routes/rento');
const groupoRoutes = require('./routes/groupo');
const teachoRoutes = require('./routes/teacho');
const testoRoutes = require('./routes/testo');
const agroRoutes = require('./routes/agro');
const gameoRoutes = require('./routes/gameo');
const siaRoutes = require('./routes/sia');
const familyRoutes = require('./routes/family');
const makkalRoutes = require('./routes/makkal');
const ecosystem360Routes = require('./routes/ecosystem360');
const educationRoutes = require('./routes/education');
const payRoutes = require('./routes/pay');
const telegramRoutes = require('./routes/telegram');
const { router: modulesRoutes } = require('./routes/modules');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const authRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 25,
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please wait a few minutes or unlock via WhatsApp.',
});
const { createGuestAiQuota } = require('./middleware/guestAiQuota');

const guestAiLimiter = createGuestAiQuota({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.SUPRO_GUEST_AI_MAX_PER_HOUR || 15),
});

const aiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 45,
  keyPrefix: 'ai',
  message: 'Too many AI requests. Please wait a few seconds before asking again.',
});

// Global Middlewares
app.use(securityHeadersMiddleware);
app.use(cors());
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip') || req.path.includes('/realtime')) {
    return next();
  }
  const origJson = res.json.bind(res);
  res.json = (body) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr && jsonStr.length > 1024 && !res.headersSent) {
        const gz = zlib.gzipSync(Buffer.from(jsonStr, 'utf8'));
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(gz.length));
        return res.end(gz);
      }
    } catch (_) {}
    return origJson(body);
  };
  return next();
});
app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Protect auth brute-force & AI credit flood endpoints
app.use(['/api/auth/pin', '/api/auth/pin/set', '/api/auth/otp', '/api/auth/request-otp', '/api/auth/verify-otp', '/api/auth/check-otp'], authRateLimiter);
app.use(['/api/ai', '/api/ai/generate', '/api/solve', '/api/sia/chat'], guestAiLimiter, aiRateLimiter);

// Root Welcome Route
app.get('/', (req, res) => {
  res.status(200).send(`
    <html>
      <head><title>AISOLOGY — The Study of Super-Intelligence | aisology.win · Aishlee Technology</title></head>
      <body style="font-family: Arial, sans-serif; text-align: center; margin-top: 50px;">
        <h1>🎓 AISOLOGY — The Study of Super-Intelligence</h1>
        <p>By <strong>Aishlee Technology</strong> · Official Cloud API Gateway (<code>api.aisology.win</code> / <code>aisology.win</code>) for Ages 3–25 Learning, Coaching &amp; Admissions.</p>
        <p>Status: <span style="color: green; font-weight: bold;">Online &amp; Healthy</span> • <a href="https://aisology.win">aisology.win</a></p>
      </body>
    </html>
  `);
});

// System Health Check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'UP',
    brand: 'AISOLOGY',
    company: 'Aishlee Technology',
    tagline: 'The Study of Super-Intelligence',
    domain: 'aisology.win',
    contact: {
      hello: OFFICIAL_EMAILS.hello,
      support: OFFICIAL_EMAILS.support,
      privacy: OFFICIAL_EMAILS.privacy,
      legal: OFFICIAL_EMAILS.legal,
      partners: OFFICIAL_EMAILS.partners,
      grievance: OFFICIAL_EMAILS.grievance,
      security: OFFICIAL_EMAILS.security,
    },
    message: 'AISOLOGY — The Study of Super-Intelligence API (Aishlee Technology) is running!',
    node_version: process.version,
    timestamp: new Date().toISOString()
  });
});

// Public Official Contact & App Directory
app.get('/api/config/official', (req, res) => {
  res.status(200).json({
    brand: 'AISOLOGY',
    company: 'Aishlee Technology',
    tagline: 'The Study of Super-Intelligence',
    domain: 'aisology.win',
    urls: {
      web: 'https://aisology.win',
      download: 'https://aisology.win/download',
      api: 'https://api.aisology.win',
      cdn: 'https://cdn.aisology.win',
      r2: 'https://r2.aisology.win',
    },
    emails: {
      hello: OFFICIAL_EMAILS.hello,
      support: OFFICIAL_EMAILS.support,
      privacy: OFFICIAL_EMAILS.privacy,
      legal: OFFICIAL_EMAILS.legal,
      partners: OFFICIAL_EMAILS.partners,
      grievance: OFFICIAL_EMAILS.grievance,
      security: OFFICIAL_EMAILS.security,
      info: OFFICIAL_EMAILS.info,
    },
  });
});

// Mount Domain Routers
app.use('/api/auth', authRoutes);
app.use('/api/telegram', telegramRoutes);
app.use('/api/dealo', dealoRoutes);
app.use('/api/rento', rentoRoutes);
app.use('/api/groupo', groupoRoutes);
app.use('/api/tuto', teachoRoutes);
app.use('/api/testo', testoRoutes);

// Legacy backward-compatibility alias for QBank search (/api/qbank/search)
app.use('/api/qbank', teachoRoutes);

// Agro & Farm Media
app.use('/api/agro', agroRoutes);
app.use('/api', agroRoutes);

// GameO & Rewards
app.use('/api/gameo', gameoRoutes);
app.use('/api', gameoRoutes);

// SIA (Super Intelligent Agent) — Meta AI Hackathon 2026 Engine
app.use('/api/sia', siaRoutes);
app.use('/api/sia', makkalRoutes);
app.use('/sia', siaRoutes);

// Unified Family, Student, Agriculture, Entrepreneur & Pincode Geo Routes
app.use('/api/family', familyRoutes);
app.use('/api/geo', familyRoutes);
app.use('/api/360', ecosystem360Routes);
app.use('/api/edu', educationRoutes);
app.use('/api/pay', payRoutes);

// Merged Makkal SIA Civic, Petition, TNeGA, Agriculture & Education Engines
app.use('/api', makkalRoutes);

// General Core Ecosystem Routers
app.use('/api', modulesRoutes);
app.use('/api', rideoRoutes);
app.use('/api', wacrmRoutes);

// Centralized 404 Handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found', path: req.originalUrl });
});

// Centralized Error Handler
app.use((err, req, res, next) => {
  console.error('[UNHANDLED ERROR]', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {})
  });
});

module.exports = app;
