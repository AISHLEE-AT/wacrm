const { pool } = require('../db');
const { normalizePhone } = require('./geo');

const TAMIL_FOOD_NUTRITION = {
  idli: [75, 2.5],
  dosa: [130, 3.2],
  pongal: [280, 7.0],
  ragi: [210, 6.5],
  koozh: [180, 5.5],
  kambu: [200, 6.0],
  thinai: [190, 5.8],
  sambar: [140, 6.0],
  rasam: [60, 1.5],
  keerai: [90, 4.5],
  spinach: [90, 4.5],
  sundal: [170, 9.0],
  egg: [78, 6.3],
  muttai: [78, 6.3],
  fish: [210, 22.0],
  chicken: [240, 25.0],
  rice: [210, 4.2],
  sadam: [210, 4.2],
  curd: [98, 4.5],
  buttermilk: [45, 2.0],
  milk: [120, 6.0],
  banana: [105, 1.3],
  papaya: [60, 0.8],
  millet: [200, 6.2],
};

function analyzeTamilMeal(foodDescription = '', mealType = 'Lunch', hydrationGlasses = 3) {
  const lower = String(foodDescription || '').toLowerCase();
  let totalCal = 0;
  let totalProtein = 0;
  const matched = [];

  for (const [key, [cal, prot]] of Object.entries(TAMIL_FOOD_NUTRITION)) {
    if (lower.includes(key)) {
      matched.push(key);
      totalCal += cal;
      totalProtein += prot;
    }
  }
  if (matched.length === 0) {
    totalCal = 380;
    totalProtein = 11.0;
  }

  const tips = [];
  if (totalProtein < 14) {
    tips.push('Add protein (1 bowl Channa Sundal, 1 Boiled Egg, or Curd) for student energy & focus.');
  }
  if (!lower.includes('keerai') && !lower.includes('spinach') && !lower.includes('sambar')) {
    tips.push('Include Keerai (greens) or Drumstick Sambar in your next meal for iron & vitamins.');
  }
  if (Number(hydrationGlasses || 0) < 3) {
    tips.push('Drink 2 more glasses of water or spiced buttermilk (நீர்மோர்) before the next study/work block.');
  }
  if (tips.length === 0) {
    tips.push('Balanced Tamil home meal! Great steady energy for 8-hour study & family wellness.');
  }

  return {
    estimated_calories: totalCal,
    protein_g: Math.round(totalProtein * 10) / 10,
    matched_items: matched,
    ai_feedback: `[${mealType}] ${tips.join(' ')} (General wellness guidance — consult a doctor for medical conditions.)`,
  };
}

async function getLocalFarmerDietMatches(pincode = '', district = '') {
  const cleanPin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  const res = await pool.query(
    `SELECT id, title, category, price, unit, seller_name, seller_phone, seller_whatsapp, pincode, district, location_name
     FROM public.market_listings
     WHERE status IN ('approved', 'active')
       AND category IN ('farm_produce', 'cereals', 'dairy', 'livestock')
       AND (($1 <> '' AND pincode = $1) OR ($2 <> '' AND district ILIKE $2) OR TRUE)
     ORDER BY (CASE WHEN $1 <> '' AND pincode = $1 THEN 0 ELSE 1 END), created_at DESC
     LIMIT 5`,
    [cleanPin, district ? `%${district}%` : '']
  ).catch(() => ({ rows: [] }));

  return (res.rows || []).map((r) => {
    let benefit = 'Fresh local farm nutrition for student concentration & family immunity.';
    const lower = `${r.title} ${r.category}`.toLowerCase();
    if (/keerai|spinach|greens|murungai|drumstick/.test(lower)) {
      benefit = 'Rich in iron & folate — ideal for growing students & family health.';
    } else if (/coconut|elaneer|fruit|banana|papaya/.test(lower)) {
      benefit = 'Natural electrolytes & vitamins for active study hours.';
    } else if (/milk|egg|ponni|millet|ragi|cereals/.test(lower)) {
      benefit = 'Sustained complex carbs & bio-available protein for long exam prep.';
    }
    return {
      listing_id: r.id,
      title: r.title,
      price: Number(r.price || 0),
      unit: r.unit,
      pincode: r.pincode,
      seller_name: r.seller_name,
      seller_phone: r.seller_whatsapp || r.seller_phone,
      whatsapp_link: `https://wa.me/91${String(r.seller_whatsapp || r.seller_phone || '').replace(/\D/g, '').slice(-10)}`,
      diet_benefit: benefit,
    };
  });
}

async function logFamilyDietMeal({
  phone,
  meal_type = 'Lunch',
  food_description,
  hydration_glasses = 3,
  member_id = null,
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');
  if (!food_description || !String(food_description).trim()) {
    throw new Error('food_description is required');
  }

  const profRes = await pool.query(
    `SELECT family_id, pincode, district FROM public.profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`,
    [clean10]
  ).catch(() => ({ rows: [] }));
  const prof = profRes.rows[0] || {};
  const analysis = analyzeTamilMeal(food_description, meal_type, hydration_glasses);

  const ins = await pool.query(
    `INSERT INTO public.family_diet_logs (
       phone, family_id, member_id, meal_type, food_description,
       estimated_calories, protein_g, hydration_glasses, ai_feedback, pincode
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      clean10,
      prof.family_id || null,
      member_id || null,
      meal_type,
      String(food_description).trim().slice(0, 400),
      analysis.estimated_calories,
      analysis.protein_g,
      Number(hydration_glasses || 3),
      analysis.ai_feedback,
      prof.pincode || null,
    ]
  );

  const farmerMatches = await getLocalFarmerDietMatches(prof.pincode, prof.district);
  return {
    log: ins.rows[0],
    analysis,
    local_farmer_diet_matches: farmerMatches,
  };
}

async function getFamilyDietSummary(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  const [profRes, dietProfRes, logsRes] = await Promise.all([
    pool.query(`SELECT pincode, district, full_name FROM public.profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT * FROM public.family_diet_profiles WHERE phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT * FROM public.family_diet_logs WHERE phone = $1 ORDER BY created_at DESC LIMIT 12`, [clean10]).catch(() => ({ rows: [] })),
  ]);

  const prof = profRes.rows[0] || {};
  const matches = await getLocalFarmerDietMatches(prof.pincode, prof.district);

  return {
    phone: clean10,
    pincode: prof.pincode || null,
    district: prof.district || 'Tamil Nadu',
    diet_profile: dietProfRes.rows[0] || {
      phone: clean10,
      diet_style: 'Balanced Tamil Home',
      health_goal: 'Student Focus & Family Wellness',
      allergies: '',
    },
    logs: logsRes.rows || [],
    local_farmer_diet_matches: matches,
  };
}

module.exports = {
  analyzeTamilMeal,
  getLocalFarmerDietMatches,
  logFamilyDietMeal,
  getFamilyDietSummary,
};
