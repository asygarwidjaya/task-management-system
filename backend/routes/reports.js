const express = require('express');
const router  = express.Router();
const path    = require('path');
const fs      = require('fs');
const { pool }= require('../db/database');
const auth    = require('../middleware/auth');
const { upload } = require('../middleware/upload');

// Ensure report_attachments table exists
async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS report_attachments (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      report_id     INT          NOT NULL,
      filename      VARCHAR(255) NOT NULL,
      original_name VARCHAR(255) NOT NULL,
      mime_type     VARCHAR(100) NOT NULL,
      size          INT          NOT NULL,
      uploaded_by   INT          NOT NULL,
      uploaded_at   DATETIME     DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (report_id)   REFERENCES daily_reports(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}
ensureTable().catch(console.error);

const REPORT_SELECT = `
  SELECT r.id, r.report_date, r.content, r.created_at,
         u.id AS user_id, u.name AS user_name, u.avatar_color, u.avatar_photo
  FROM daily_reports r JOIN users u ON r.user_id=u.id
`;

async function enrichReports(reports) {
  if (!reports.length) return reports;
  const ids = reports.map(r => r.id);
  const [atts] = await pool.query(
    `SELECT ra.*, u.name AS uploader_name FROM report_attachments ra JOIN users u ON ra.uploaded_by=u.id WHERE ra.report_id IN (?) ORDER BY ra.uploaded_at ASC`,
    [ids]
  );
  const map = {};
  atts.forEach(a => { if (!map[a.report_id]) map[a.report_id]=[]; map[a.report_id].push(a); });
  return reports.map(r => ({ ...r, attachments: map[r.id] || [] }));
}

// GET /api/reports
router.get('/', auth, async (req, res) => {
  try {
    const { month, year } = req.query;
    const monthInt = Number.isFinite(Number(month)) ? parseInt(month, 10) : null;
    const yearInt  = Number.isFinite(Number(year))  ? parseInt(year, 10)  : null;

    let where = '';
    const params = [];

    if (monthInt >= 1 && monthInt <= 12 && yearInt && yearInt >= 1900) {
      where = ' WHERE MONTH(r.report_date) = ? AND YEAR(r.report_date) = ?';
      params.push(monthInt, yearInt);
    } else if (yearInt && yearInt >= 1900) {
      where = ' WHERE YEAR(r.report_date) = ?';
      params.push(yearInt);
    } else if (monthInt >= 1 && monthInt <= 12) {
      where = ' WHERE MONTH(r.report_date) = ?';
      params.push(monthInt);
    }

    const [reports] = await pool.query(REPORT_SELECT + where + ' ORDER BY r.report_date DESC', params);
    res.json(await enrichReports(reports));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/reports
router.post('/', auth, upload.array('attachments', 5), async (req, res) => {
  const { report_date, content } = req.body;
  if (!report_date || !content) return res.status(400).json({ error: 'Tanggal dan isi laporan wajib diisi.' });
  try {
    const [result] = await pool.query(
      'INSERT INTO daily_reports (user_id,report_date,content) VALUES (?,?,?)',
      [req.user.id, report_date, content.trim()]
    );
    const reportId = result.insertId;
    if (req.files?.length) {
      const vals = req.files.map(f => [reportId, f.filename, f.originalname, f.mimetype, f.size, req.user.id]);
      await pool.query('INSERT INTO report_attachments (report_id,filename,original_name,mime_type,size,uploaded_by) VALUES ?', [vals]);
    }
    const [rows] = await pool.query(REPORT_SELECT + ' WHERE r.id=?', [reportId]);
    const [enriched] = await enrichReports(rows);
    res.status(201).json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;