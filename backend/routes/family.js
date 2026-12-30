const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { pool } = require('../db');
const { JWT_SECRET } = require('../middleware/auth');
const { normalizePhone, resolvePincode, resolveCoordinates, TN_DISTRICTS } = require('../services/geo');
const {
  HUB_CONFIG,
  quickSetupUserAndFamily,
  getFamilyHub,
  addFamilyMember,
  updateFamilyMember,
  switchActiveHub,
  getInstantQuizQuestion,
  publishLocalDeal,
  getFamilyVault,
  addFamilyVaultDoc,
} = require('../services/familyService');

// 1. GET /api/geo/resolve?pincode=625214 and /api/geo/pincode/:pincode
router.get('/resolve', async (req, res) => {
  const { pincode } = req.query;
  if (!pincode) {
    return res.status(400).json({ error: '6-digit pincode is required' });
  }
  const geo = await resolvePincode(pincode);
  if (!geo) {
    return res.status(400).json({ error: 'Invalid 6-digit pincode format' });
  }
  res.json({ status: 'success', geo });
});

router.get('/pincode/:pincode', async (req, res) => {
  const geo = await resolvePincode(req.params.pincode);
  if (!geo) {
    return res.status(400).json({ error: 'Invalid 6-digit pincode format' });
  }
  res.json({ status: 'success', geo });
});

// 2. GET /api/geo/reverse?lat=10.024&lng=78.012
router.get('/reverse', async (req, res) => {
  const { lat, lng, latitude, longitude } = req.query;
  const effLat = lat ?? latitude;
  const effLng = lng ?? longitude;
  if (effLat === undefined || effLng === undefined) {
    return res.status(400).json({ error: 'lat and lng are required' });
  }
  const geo = await resolveCoordinates(effLat, effLng);
  if (!geo) {
    return res.status(400).json({ error: 'Invalid coordinates' });
  }
  res.json({ status: 'success', geo });
});

// 3. GET /api/geo/districts
router.get('/districts', (req, res) => {
  res.json({ status: 'success', count: TN_DISTRICTS.length, districts: TN_DISTRICTS });
});

// 4. POST /api/family/quick-setup (Apple-simple 1-2 step onboarding)
router.post('/quick-setup', async (req, res) => {
  try {
    const result = await quickSetupUserAndFamily(req.body || {});
    res.json({
      status: 'success',
      message: 'Family profile and pincode location saved',
      ...result,
    });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 5. GET /api/family/hub?phone=9123596988
router.get('/hub', async (req, res) => {
  try {
    const { phone } = req.query;
    if (!phone) {
      return res.json({ status: 'success', registered: false, hubs: Object.values(HUB_CONFIG) });
    }
    let includeGeminiKey = false;
    const authHdr = req.headers['authorization'];
    const token = authHdr && authHdr.split(' ')[1];
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const target10 = normalizePhone(phone).clean10;
        const tok10 = normalizePhone(decoded?.phone || '').clean10;
        if (target10 && tok10 === target10) includeGeminiKey = true;
      } catch (_) {}
    }
    const hub = await getFamilyHub(phone, { includeGeminiKey });
    res.json({ status: 'success', ...hub });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 6. POST /api/family/members
router.post('/members', async (req, res) => {
  try {
    const result = await addFamilyMember(req.body || {});
    res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 7. PATCH & DELETE /api/family/members/:id
router.patch('/members/:id', async (req, res) => {
  try {
    const result = await updateFamilyMember(req.params.id, req.body || {});
    res.json({ status: 'success', ...result });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.delete('/members/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query(`DELETE FROM family_members WHERE id = $1 AND is_primary = false`, [id]);
    res.json({ status: 'success' });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 7b. Local Store Deal Publishing (Zero Commission)
router.post('/deal', async (req, res) => {
  try {
    const deal = await publishLocalDeal(req.body || {});
    res.status(201).json({ status: 'success', deal });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 7c. Family Digital Document Vault
router.get('/vault', async (req, res) => {
  const vault = await getFamilyVault(req.query.phone || '');
  res.json({ status: 'success', vault });
});

router.post('/vault', async (req, res) => {
  try {
    const out = await addFamilyVaultDoc(req.body || {});
    res.status(201).json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 8. PATCH /api/family/switch-hub
router.patch('/switch-hub', async (req, res) => {
  try {
    const body = req.body || {};
    const {
      switchRegisteredUserMode,
      buildNextStepsForRole,
    } = require('../services/onboardingFlowService');

    if (body.check_special_inputs || (body.mode_inputs && typeof body.mode_inputs === 'object')) {
      const modeOut = await switchRegisteredUserMode({
        phone: body.phone,
        role_id: body.role_id || body.roleId,
        hub_category: body.hub_category || body.hub || body.category,
        mode_inputs: body.mode_inputs || body.selections || {},
        check_special_inputs: Boolean(body.check_special_inputs),
      });
      return res.json({ status: 'success', ...modeOut });
    }

    const out = await switchActiveHub(
      body.phone,
      body.hub_category || body.hub || body.category,
      body.role_id || body.roleId || null
    );
    const hub = body.phone ? await getFamilyHub(body.phone).catch(() => null) : null;
    const next_steps = buildNextStepsForRole(out.effective_role_id || out.hub, hub?.profile?.onboarding_answers || {}, hub?.geo);
    res.json({ status: 'success', ...out, next_steps });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 9. GET /api/family/quiz
router.get('/quiz', async (req, res) => {
  const q = await getInstantQuizQuestion(req.query.exam || null);
  res.json({ status: 'success', question: q });
});

module.exports = router;
