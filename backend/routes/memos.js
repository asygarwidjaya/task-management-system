const express = require('express');
const router  = express.Router();
const path    = require('path');
const fs      = require('fs');
const { pool }= require('../db/database');
const auth    = require('../middleware/auth');
const { upload } = require('../middleware/upload');

const MEMO_SELECT = `
  SELECT
    m.id, m.memo_number, m.memo_date, m.memo_from,
    m.short_description, m.description, m.created_at,
    u.id AS author_id, u.name AS author_name, u.avatar_color
  FROM memos m
  JOIN users u ON m.author_id = u.id
`;

async function enrichWithAttachments(memos) {
  if (!memos.length) return memos;
  const ids = memos.map(m => m.id);
  const [atts] = await pool.query(
    `SELECT ma.*, u.name AS uploader_name
     FROM memo_attachments ma JOIN users u ON ma.uploaded_by = u.id
     WHERE ma.memo_id IN (?) ORDER BY ma.uploaded_at ASC`,
    [ids]
  );
  const map = {};
  atts.forEach(a => {
    if (!map[a.memo_id]) map[a.memo_id] = [];
    map[a.memo_id].push(a);
  });
  return memos.map(m => ({ ...m, attachments: map[m.id] || [] }));
}

// GET /api/memos
router.get('/', auth, async (req, res) => {
  try {
    const { month, year } = req.query;
    const monthInt = Number.isFinite(Number(month)) ? parseInt(month, 10) : null;
    const yearInt  = Number.isFinite(Number(year))  ? parseInt(year, 10)  : null;

    let where = '';
    const params = [];

    if (monthInt >= 1 && monthInt <= 12 && yearInt && yearInt >= 1900) {
      where = ' WHERE MONTH(m.memo_date) = ? AND YEAR(m.memo_date) = ?';
      params.push(monthInt, yearInt);
    } else if (yearInt && yearInt >= 1900) {
      where = ' WHERE YEAR(m.memo_date) = ?';
      params.push(yearInt);
    } else if (monthInt >= 1 && monthInt <= 12) {
      where = ' WHERE MONTH(m.memo_date) = ?';
      params.push(monthInt);
    }

    const [memos] = await pool.query(MEMO_SELECT + where + ' ORDER BY m.memo_date DESC, m.created_at DESC', params);
    res.json(await enrichWithAttachments(memos));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/memos
router.post('/', auth, upload.array('attachments', 5), async (req, res) => {
  const { memo_number, memo_date, memo_from, short_description, description } = req.body;

  if (!memo_number?.trim())       return res.status(400).json({ error: 'No memo wajib diisi.' });
  if (!memo_date)                  return res.status(400).json({ error: 'Tanggal memo wajib diisi.' });
  if (!memo_from?.trim())          return res.status(400).json({ error: 'Memo dari wajib diisi.' });
  if (!short_description?.trim())  return res.status(400).json({ error: 'Deskripsi singkat wajib diisi.' });

  // Cek nomor memo duplikat
  const [[dup]] = await pool.query('SELECT id FROM memos WHERE memo_number = ?', [memo_number.trim()]);
  if (dup) return res.status(409).json({ error: `No memo "${memo_number}" sudah ada.` });

  try {
    const [result] = await pool.query(
      `INSERT INTO memos (memo_number, memo_date, memo_from, short_description, description, author_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        memo_number.trim(),
        memo_date,
        memo_from.trim(),
        short_description.trim(),
        description?.trim() || null,
        req.user.id
      ]
    );
    const memoId = result.insertId;

    // Save attachments
    if (req.files?.length) {
      const vals = req.files.map(f => [memoId, f.filename, f.originalname, f.mimetype, f.size, req.user.id]);
      await pool.query(
        'INSERT INTO memo_attachments (memo_id,filename,original_name,mime_type,size,uploaded_by) VALUES ?',
        [vals]
      );
    }

    const [rows] = await pool.query(MEMO_SELECT + ' WHERE m.id = ?', [memoId]);
    const [enriched] = await enrichWithAttachments(rows);
    res.status(201).json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/memos/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    const [[existing]] = await pool.query('SELECT id FROM memos WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Memo tidak ditemukan.' });

    // Hapus file attachment dari disk
    const [atts] = await pool.query('SELECT filename FROM memo_attachments WHERE memo_id = ?', [req.params.id]);
    atts.forEach(a => {
      const fp = path.join(__dirname, '..', 'uploads', a.filename);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    });

    await pool.query('DELETE FROM memos WHERE id = ?', [req.params.id]);
    res.json({ message: 'Memo berhasil dihapus.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/memos/attachments/:attId
router.delete('/attachments/:attId', auth, async (req, res) => {
  try {
    const [[att]] = await pool.query('SELECT * FROM memo_attachments WHERE id = ?', [req.params.attId]);
    if (!att) return res.status(404).json({ error: 'Attachment tidak ditemukan.' });
    const fp = path.join(__dirname, '..', 'uploads', att.filename);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    await pool.query('DELETE FROM memo_attachments WHERE id = ?', [req.params.attId]);
    res.json({ message: 'Attachment berhasil dihapus.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;