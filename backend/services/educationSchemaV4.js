const fs = require('fs');
const path = require('path');
const { pool } = require('../db');

let _v4Promise = null;

async function ensureEducationV4Tables() {
  if (_v4Promise) return _v4Promise;
  _v4Promise = (async () => {
    const sqlPath = path.join(__dirname, '..', 'schema_education_os_v4.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await pool.query(sql);
  })().catch((err) => {
    _v4Promise = null;
    throw err;
  });
  return _v4Promise;
}

function getIstDateIso(offsetDays = 0) {
  const istMs = Date.now() + 330 * 60 * 1000 + offsetDays * 86400000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function mapTrackToScope(trackKey = 'class_10') {
  const k = String(trackKey || '').toLowerCase();
  if (k === 'upsc') return 'upsc';
  if (k.startsWith('tnpsc')) return 'tnpsc';
  if (k === 'neet' || k === 'jee' || k === 'nda') return 'entrance';
  if (k === 'lkg' || k === 'ukg' || /^class_[1-5]$/.test(k)) return 'primary';
  return 'school';
}

module.exports = {
  ensureEducationV4Tables,
  getIstDateIso,
  mapTrackToScope,
};
