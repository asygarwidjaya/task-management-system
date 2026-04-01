const express = require('express');
const router  = express.Router();
const path    = require('path');
const fs      = require('fs');
const { pool }= require('../db/database');
const auth    = require('../middleware/auth');
const { upload } = require('../middleware/upload');

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Hanya admin yang dapat melakukan aksi ini.' });
  next();
}

// ─── BASE SELECT (includes assigned_at, avatar_photo) ───
const TASK_SELECT = `
  SELECT
    t.id, t.name, t.description, t.status, t.priority,
    t.due_date, t.assigned_at, t.created_at, t.updated_at,
    t.completion_note, t.completed_at,
    t.revision_note, t.reviewed_at,
    ua.id AS assignee_id, ua.name AS assignee_name,
    ua.avatar_color AS assignee_color, ua.avatar_photo AS assignee_photo,
    uc.id AS creator_id, uc.name AS creator_name,
    ub.id AS completed_by_id, ub.name AS completed_by_name,
    ur.id AS reviewed_by_id,  ur.name AS reviewed_by_name
  FROM tasks t
  LEFT JOIN users ua ON t.assignee_id  = ua.id
  LEFT JOIN users uc ON t.created_by   = uc.id
  LEFT JOIN users ub ON t.completed_by = ub.id
  LEFT JOIN users ur ON t.reviewed_by  = ur.id
`;

async function enrichWithAttachments(tasks) {
  if (!tasks.length) return tasks;
  const ids = tasks.map(t => t.id);
  const [atts] = await pool.query(
    `SELECT a.*, u.name AS uploader_name FROM attachments a JOIN users u ON a.uploaded_by=u.id WHERE a.task_id IN (?) ORDER BY a.uploaded_at ASC`,
    [ids]
  );
  const map = {};
  atts.forEach(a => {
    if (!map[a.task_id]) map[a.task_id] = { task: [], completion: [] };
    map[a.task_id][a.type].push(a);
  });
  return tasks.map(t => ({ ...t, attachments: map[t.id] || { task: [], completion: [] } }));
}

// GET /api/tasks — list with optional filters
// Query params: status, assignee_id, completed_from, completed_to, assigned_from, assigned_to
router.get('/', auth, async (req, res) => {
  try {
    const { status, assignee_id, completed_from, completed_to, assigned_from, assigned_to } = req.query;
    let sql = TASK_SELECT + ' WHERE 1=1', params = [];
    if (status)          { sql += ' AND t.status = ?';                                    params.push(status); }
    if (assignee_id)     { sql += ' AND t.assignee_id = ?';                               params.push(assignee_id); }
    if (completed_from)  { sql += ' AND DATE(t.reviewed_at) >= ?';                        params.push(completed_from); }
    if (completed_to)    { sql += ' AND DATE(t.reviewed_at) <= ?';                        params.push(completed_to); }
    if (assigned_from)   { sql += ' AND DATE(t.assigned_at) >= ?';                        params.push(assigned_from); }
    if (assigned_to)     { sql += ' AND DATE(t.assigned_at) <= ?';                        params.push(assigned_to); }
    sql += ' ORDER BY t.created_at DESC';
    const [tasks] = await pool.query(sql, params);
    res.json(await enrichWithAttachments(tasks));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/tasks/stats
router.get('/stats', auth, async (req, res) => {
  try {
    const [[totals]] = await pool.query(`
      SELECT COUNT(*) AS total,
        SUM(status='DONE') AS done, SUM(status='TODO') AS todo,
        SUM(status='IN_PROGRESS') AS in_progress,
        SUM(status='PENDING_REVIEW') AS pending_review
      FROM tasks
    `);
    const [perUser] = await pool.query(`
      SELECT u.id, u.name, u.avatar_color, u.avatar_photo,
        COUNT(t.id) AS total,
        SUM(t.status='DONE') AS done,
        SUM(t.status!='DONE' AND t.id IS NOT NULL) AS not_done
      FROM users u
      LEFT JOIN tasks t ON t.assignee_id=u.id
      WHERE u.role='member'
      GROUP BY u.id
    `);
    res.json({ totals, perUser });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/tasks/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const [rows] = await pool.query(TASK_SELECT + ' WHERE t.id=?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Task tidak ditemukan.' });
    const [enriched] = await enrichWithAttachments(rows);
    res.json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/tasks
router.post('/', auth, upload.array('attachments', 5), async (req, res) => {
  const { name, description, priority, due_date, assignee_id } = req.body;
  if (!name) return res.status(400).json({ error: 'Nama task wajib diisi.' });
  try {
    // set assigned_at if assignee given
    const assignedAt = assignee_id ? new Date() : null;
    const [result] = await pool.query(
      `INSERT INTO tasks (name,description,status,priority,due_date,assignee_id,assigned_at,created_by) VALUES (?,?,'TODO',?,?,?,?,?)`,
      [name.trim(), description||null, priority||'Normal', due_date||null, assignee_id||null, assignedAt, req.user.id]
    );
    const taskId = result.insertId;
    if (req.files?.length) {
      const vals = req.files.map(f => [taskId,'task',f.filename,f.originalname,f.mimetype,f.size,req.user.id]);
      await pool.query('INSERT INTO attachments (task_id,type,filename,original_name,mime_type,size,uploaded_by) VALUES ?', [vals]);
    }
    const [rows] = await pool.query(TASK_SELECT + ' WHERE t.id=?', [taskId]);
    const [enriched] = await enrichWithAttachments(rows);
    res.status(201).json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PATCH /api/tasks/:id
router.patch('/:id', auth, upload.array('attachments', 5), async (req, res) => {
  try {
    const [[existing]] = await pool.query('SELECT * FROM tasks WHERE id=?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Task tidak ditemukan.' });
    const { name, description, priority, due_date, assignee_id, status } = req.body;

    // If new assignee being set and didn't have one before, record assigned_at
    let assignedAt = existing.assigned_at;
    if (assignee_id !== undefined && assignee_id && !existing.assignee_id) {
      assignedAt = new Date();
    }

    await pool.query(
      `UPDATE tasks SET name=COALESCE(?,name), description=COALESCE(?,description), priority=COALESCE(?,priority),
       due_date=COALESCE(?,due_date), assignee_id=?, assigned_at=?, status=COALESCE(?,status) WHERE id=?`,
      [name||null, description||null, priority||null, due_date||null,
       assignee_id!==undefined ? (assignee_id||null) : existing.assignee_id,
       assignedAt, status||null, req.params.id]
    );
    if (req.files?.length) {
      const vals = req.files.map(f => [req.params.id,'task',f.filename,f.originalname,f.mimetype,f.size,req.user.id]);
      await pool.query('INSERT INTO attachments (task_id,type,filename,original_name,mime_type,size,uploaded_by) VALUES ?', [vals]);
    }
    const [rows] = await pool.query(TASK_SELECT + ' WHERE t.id=?', [req.params.id]);
    const [enriched] = await enrichWithAttachments(rows);
    res.json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/tasks/:id/complete
router.post('/:id/complete', auth, upload.array('attachments', 5), async (req, res) => {
  try {
    const [[task]] = await pool.query('SELECT * FROM tasks WHERE id=?', [req.params.id]);
    if (!task) return res.status(404).json({ error: 'Task tidak ditemukan.' });
    if (task.status === 'DONE') return res.status(400).json({ error: 'Task sudah selesai dan disetujui.' });
    if (task.status === 'PENDING_REVIEW') return res.status(400).json({ error: 'Task sudah menunggu persetujuan.' });
    const { completion_note } = req.body;
    await pool.query(
      `UPDATE tasks SET status='PENDING_REVIEW', completion_note=?, completed_by=?, completed_at=NOW(), revision_note=NULL WHERE id=?`,
      [completion_note||null, req.user.id, req.params.id]
    );
    if (req.files?.length) {
      const vals = req.files.map(f => [req.params.id,'completion',f.filename,f.originalname,f.mimetype,f.size,req.user.id]);
      await pool.query('INSERT INTO attachments (task_id,type,filename,original_name,mime_type,size,uploaded_by) VALUES ?', [vals]);
    }
    const [rows] = await pool.query(TASK_SELECT + ' WHERE t.id=?', [req.params.id]);
    const [enriched] = await enrichWithAttachments(rows);
    res.json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/tasks/:id/approve
router.post('/:id/approve', auth, adminOnly, async (req, res) => {
  try {
    const [[task]] = await pool.query('SELECT * FROM tasks WHERE id=?', [req.params.id]);
    if (!task) return res.status(404).json({ error: 'Task tidak ditemukan.' });
    if (task.status !== 'PENDING_REVIEW') return res.status(400).json({ error: 'Task tidak dalam status menunggu persetujuan.' });
    await pool.query(`UPDATE tasks SET status='DONE', reviewed_by=?, reviewed_at=NOW() WHERE id=?`, [req.user.id, req.params.id]);
    const [rows] = await pool.query(TASK_SELECT + ' WHERE t.id=?', [req.params.id]);
    const [enriched] = await enrichWithAttachments(rows);
    res.json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/tasks/:id/reject
router.post('/:id/reject', auth, adminOnly, async (req, res) => {
  try {
    const [[task]] = await pool.query('SELECT * FROM tasks WHERE id=?', [req.params.id]);
    if (!task) return res.status(404).json({ error: 'Task tidak ditemukan.' });
    if (task.status !== 'PENDING_REVIEW') return res.status(400).json({ error: 'Task tidak dalam status menunggu persetujuan.' });
    const { revision_note } = req.body;
    if (!revision_note?.trim()) return res.status(400).json({ error: 'Catatan revisi wajib diisi.' });
    const [compAtts] = await pool.query(`SELECT filename FROM attachments WHERE task_id=? AND type='completion'`, [req.params.id]);
    compAtts.forEach(a => { const fp = path.join(__dirname,'..','uploads',a.filename); if(fs.existsSync(fp)) fs.unlinkSync(fp); });
    await pool.query(`DELETE FROM attachments WHERE task_id=? AND type='completion'`, [req.params.id]);
    await pool.query(
      `UPDATE tasks SET status='TODO', completion_note=NULL, completed_by=NULL, completed_at=NULL, reviewed_by=?, reviewed_at=NOW(), revision_note=? WHERE id=?`,
      [req.user.id, revision_note.trim(), req.params.id]
    );
    const [rows] = await pool.query(TASK_SELECT + ' WHERE t.id=?', [req.params.id]);
    const [enriched] = await enrichWithAttachments(rows);
    res.json(enriched);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/tasks/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    const [[existing]] = await pool.query('SELECT id FROM tasks WHERE id=?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Task tidak ditemukan.' });
    const [atts] = await pool.query('SELECT filename FROM attachments WHERE task_id=?', [req.params.id]);
    atts.forEach(a => { const fp = path.join(__dirname,'..','uploads',a.filename); if(fs.existsSync(fp)) fs.unlinkSync(fp); });
    await pool.query('DELETE FROM tasks WHERE id=?', [req.params.id]);
    res.json({ message: 'Task berhasil dihapus.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/tasks/attachments/:attId
router.delete('/attachments/:attId', auth, async (req, res) => {
  try {
    const [[att]] = await pool.query('SELECT * FROM attachments WHERE id=?', [req.params.attId]);
    if (!att) return res.status(404).json({ error: 'Attachment tidak ditemukan.' });
    const fp = path.join(__dirname,'..','uploads',att.filename);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    await pool.query('DELETE FROM attachments WHERE id=?', [req.params.attId]);
    res.json({ message: 'Attachment berhasil dihapus.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
