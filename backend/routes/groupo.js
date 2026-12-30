const express = require('express');
const router = express.Router();
const { pool } = require('../db');

// 1. Get Groups (with optional phone filter)
router.get('/groups', async (req, res) => {
  const { phone } = req.query;
  try {
    if (phone) {
      const result = await pool.query(
        `SELECT DISTINCT g.* FROM groupo_groups g 
         LEFT JOIN groupo_members m ON m.group_id = g.id 
         WHERE g.leader_phone = $1 OR m.phone = $1 
         ORDER BY g.created_at DESC`,
        [phone]
      );
      return res.json(result.rows);
    }
    
    const result = await pool.query(`SELECT * FROM groupo_groups ORDER BY created_at DESC`);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get User Status
router.get('/status', async (req, res) => {
  const { phone } = req.query;
  try {
    const leaderRes = await pool.query(`SELECT * FROM groupo_groups WHERE leader_phone = $1 LIMIT 1`, [phone]);
    if (leaderRes.rows.length > 0) {
       return res.json({ isLeader: true, isMember: true, role: 'President', group: leaderRes.rows[0] });
    }
    const memberRes = await pool.query(
      `SELECT m.*, g.name as group_name, g.category_label 
       FROM groupo_members m 
       JOIN groupo_groups g ON m.group_id = g.id 
       WHERE m.phone = $1 LIMIT 1`,
      [phone]
    );
    if (memberRes.rows.length > 0) {
       return res.json({
         isLeader: false,
         isMember: true,
         role: memberRes.rows[0].role,
         group: {
           id: memberRes.rows[0].group_id,
           name: memberRes.rows[0].group_name,
           category_label: memberRes.rows[0].category_label
         }
       });
    }
    res.json({ isLeader: false, isMember: false, role: 'None' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get Group Members
router.get('/groups/:groupId/members', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM groupo_members WHERE group_id = $1 ORDER BY created_at ASC`,
      [req.params.groupId]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Update Member (e.g., mark paid)
router.patch('/members/:id', async (req, res) => {
  const { current_month_paid, savings_amount } = req.body;
  try {
    let updateQuery = `UPDATE groupo_members SET updated_at = NOW()`;
    const params = [];
    if (current_month_paid !== undefined) {
      params.push(current_month_paid);
      updateQuery += `, current_month_paid = $${params.length}`;
    }
    if (savings_amount !== undefined) {
      params.push(savings_amount);
      updateQuery += `, savings_amount = $${params.length}`;
    }
    params.push(req.params.id);
    updateQuery += ` WHERE id = $${params.length} RETURNING *`;

    const result = await pool.query(updateQuery, params);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Create New Group (SHG / FPO / SportsClub / BusinessGroup)
router.post('/groups', async (req, res) => {
  const b = req.body || {};
  const leaderPhone = String(b.leader_phone || '').replace(/\D/g, '').slice(-10);
  const leaderName = String(b.leader_name || 'Group Leader').trim();
  const name = String(b.name || '').trim();
  const category = String(b.category || 'WomenSHG').trim();
  const village = String(b.village || '').trim();
  const district = String(b.district || 'Tamil Nadu').trim();
  const pincode = String(b.pincode || '').replace(/\D/g, '').slice(0, 6);
  const monthlySavings = Math.max(0, Number(b.monthly_savings_per_member || 500));

  if (!leaderPhone || !name || !village) {
    return res.status(400).json({ error: 'leader_phone, group name, and village are required' });
  }

  const labelMap = {
    WomenSHG: 'மகளிர் சுயஉதவி குழு (Mathi SHG)',
    FarmerFPO: 'உழவர் உற்பத்தியாளர் குழு (FPO)',
    SportsClub: 'இளைஞர் & விளையாட்டு குழு',
    BusinessGroup: 'சிறு வணிகர்கள் சங்கம்',
  };

  try {
    const grpRes = await pool.query(
      `INSERT INTO groupo_groups
         (leader_phone, leader_name, name, category, category_label, tagline, village, district, pincode, monthly_savings_per_member, total_savings_pool)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
       RETURNING *`,
      [
        leaderPhone,
        leaderName,
        name,
        category,
        b.category_label || labelMap[category] || category,
        b.tagline || `${village}, ${district}`,
        village,
        district,
        pincode || null,
        monthlySavings,
      ]
    );
    const created = grpRes.rows[0];
    await pool.query(
      `INSERT INTO groupo_members (group_id, phone, name, role, current_month_paid, savings_amount, total_savings_accumulated)
       VALUES ($1, $2, $3, 'President', true, $4, $4)
       ON CONFLICT (group_id, phone) DO NOTHING`,
      [created.id, leaderPhone, leaderName, monthlySavings]
    );
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Add Member or Record Contribution to a Group
router.post('/groups/:groupId/members', async (req, res) => {
  const b = req.body || {};
  const phone = String(b.phone || '').replace(/\D/g, '').slice(-10);
  const name = String(b.name || '').trim();
  const savingsAmount = Math.max(0, Number(b.savings_amount || 0));
  if (!phone || !name) {
    return res.status(400).json({ error: 'Valid phone and member name are required' });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO groupo_members (group_id, phone, name, role, current_month_paid, savings_amount, total_savings_accumulated)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       ON CONFLICT (group_id, phone) DO UPDATE SET
         name = COALESCE(NULLIF(EXCLUDED.name, ''), groupo_members.name),
         current_month_paid = EXCLUDED.current_month_paid,
         savings_amount = EXCLUDED.savings_amount,
         total_savings_accumulated = groupo_members.total_savings_accumulated + EXCLUDED.savings_amount,
         updated_at = NOW()
       RETURNING *`,
      [req.params.groupId, phone, name, b.role || 'Member', b.current_month_paid !== false, savingsAmount]
    );
    if (savingsAmount > 0) {
      await pool.query(
        `UPDATE groupo_groups SET total_savings_pool = COALESCE(total_savings_pool, 0) + $1 WHERE id = $2`,
        [savingsAmount, req.params.groupId]
      ).catch(() => {});
    }
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
