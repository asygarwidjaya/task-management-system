const express      = require('express');
const router       = express.Router();
const bcrypt       = require('bcryptjs');
const path         = require('path');
const fs           = require('fs');
const { pool }     = require('../db/database');
const auth         = require('../middleware/auth');
const { uploadAvatar } = require('../middleware/upload');

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Hanya admin yang dapat melakukan aksi ini.' });
  next();
}

const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.role, u.avatar_color, u.avatar_photo, u.created_at,
    COUNT(t.id) AS total_tasks,
    SUM(CASE WHEN t.status='DONE' THEN 1 ELSE 0 END) AS done_tasks
  FROM users u
  LEFT JOIN tasks t ON t.assignee_id = u.id
  GROUP BY u.id
`;

// GET /api/users
router.get('/', auth, async (req, res) => {
  try {
    const [users] = await pool.query(USER_SELECT + ' ORDER BY FIELD(u.role,"admin","member"), u.name');
    res.json(users);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/users/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const [[user]] = await pool.query('SELECT id,name,email,role,avatar_color,avatar_photo,created_at FROM users WHERE id=?', [req.params.id]);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan.' });
    res.json(user);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/users — Admin: buat akun staff baru (dengan optional avatar)
router.post('/', auth, adminOnly, uploadAvatar.single('avatar'), async (req, res) => {
  const { name, email, password, role, avatar_color } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Nama wajib diisi.' });
  if (!email?.trim()) return res.status(400).json({ error: 'Email wajib diisi.' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password minimal 6 karakter.' });

  const emailLower = email.trim().toLowerCase();
  try {
    const [[existing]] = await pool.query('SELECT id FROM users WHERE email=?', [emailLower]);
    if (existing) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(409).json({ error: 'Email sudah terdaftar.' });
    }
    const COLORS = ['#1D63ED','#7C3AED','#EA580C','#0891B2','#BE185D','#16A34A','#B45309','#DC2626'];
    const randomColor = COLORS[Math.floor(Math.random() * COLORS.length)];
    const hash = bcrypt.hashSync(password, 10);
    const avatarPhoto = req.file ? 'avatars/' + req.file.filename : null;

    const [result] = await pool.query(
      'INSERT INTO users (name,email,password,role,avatar_color,avatar_photo) VALUES (?,?,?,?,?,?)',
      [name.trim(), emailLower, hash, role==='admin'?'admin':'member', avatar_color||randomColor, avatarPhoto]
    );
    const [[newUser]] = await pool.query('SELECT id,name,email,role,avatar_color,avatar_photo,created_at FROM users WHERE id=?', [result.insertId]);
    res.status(201).json(newUser);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PATCH /api/users/:id — Admin: update (termasuk ganti avatar)
router.patch('/:id', auth, adminOnly, uploadAvatar.single('avatar'), async (req, res) => {
  try {
    const [[target]] = await pool.query('SELECT * FROM users WHERE id=?', [req.params.id]);
    if (!target) return res.status(404).json({ error: 'User tidak ditemukan.' });
    if (target.id === req.user.id && req.body.role && req.body.role !== 'admin')
      return res.status(400).json({ error: 'Admin tidak dapat mengubah role dirinya sendiri.' });

    const { name, email, password, role, avatar_color } = req.body;
    let newHash = target.password;
    if (password) {
      if (password.length < 6) return res.status(400).json({ error: 'Password minimal 6 karakter.' });
      newHash = bcrypt.hashSync(password, 10);
    }
    if (email && email.trim().toLowerCase() !== target.email) {
      const [[conflict]] = await pool.query('SELECT id FROM users WHERE email=? AND id!=?', [email.trim().toLowerCase(), target.id]);
      if (conflict) { if (req.file) fs.unlinkSync(req.file.path); return res.status(409).json({ error: 'Email sudah digunakan.' }); }
    }

    // Handle avatar photo
    let avatarPhoto = target.avatar_photo;
    if (req.file) {
      // Delete old avatar file if exists
      if (target.avatar_photo) {
        const oldPath = path.join(__dirname, '..', 'uploads', target.avatar_photo);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
      avatarPhoto = 'avatars/' + req.file.filename;
    }
    // If explicitly removing photo
    if (req.body.remove_avatar === 'true') {
      if (target.avatar_photo) {
        const oldPath = path.join(__dirname, '..', 'uploads', target.avatar_photo);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
      avatarPhoto = null;
    }

    await pool.query(
      `UPDATE users SET name=COALESCE(?,name), email=COALESCE(?,email), password=?, role=COALESCE(?,role), avatar_color=COALESCE(?,avatar_color), avatar_photo=? WHERE id=?`,
      [name?.trim()||null, email?.trim().toLowerCase()||null, newHash,
       role?(role==='admin'?'admin':'member'):null,
       avatar_color||null, avatarPhoto, req.params.id]
    );
    const [[updated]] = await pool.query('SELECT id,name,email,role,avatar_color,avatar_photo,created_at FROM users WHERE id=?', [req.params.id]);
    res.json(updated);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/users/:id
router.delete('/:id', auth, adminOnly, async (req, res) => {
  try {
    const [[target]] = await pool.query('SELECT * FROM users WHERE id=?', [req.params.id]);
    if (!target) return res.status(404).json({ error: 'User tidak ditemukan.' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'Anda tidak dapat menghapus akun sendiri.' });
    // Delete avatar file
    if (target.avatar_photo) {
      const fp = path.join(__dirname, '..', 'uploads', target.avatar_photo);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }
    await pool.query('UPDATE tasks SET assignee_id=NULL WHERE assignee_id=?', [target.id]);
    await pool.query('DELETE FROM daily_reports WHERE user_id=?', [target.id]);
    await pool.query('DELETE FROM memos WHERE author_id=?', [target.id]);
    await pool.query('DELETE FROM users WHERE id=?', [target.id]);
    res.json({ message: `Akun "${target.name}" berhasil dihapus.` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
