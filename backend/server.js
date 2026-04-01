require('dotenv').config();
const express        = require('express');
const cors           = require('cors');
const path           = require('path');
const { initSchema } = require('./db/database');

const app  = express();
const PORT = process.env.PORT || 5000;

app.use(cors({ origin: '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.use('/api/auth',    require('./routes/auth'));
app.use('/api/tasks',   require('./routes/tasks'));
app.use('/api/users',   require('./routes/users'));
app.use('/api/memos',   require('./routes/memos'));
app.use('/api/reports', require('./routes/reports'));

app.get('/api/health', (req, res) => res.json({ status: 'OK', db: 'MySQL', time: new Date().toISOString() }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html')));

// Init DB schema first, then start server
initSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n🏦 BTN Middle Bucket — Task Management System (MySQL)`);
      console.log(`✅ Server: http://localhost:${PORT}`);
      console.log(`🗄️  Database: ${process.env.DB_NAME}@${process.env.DB_HOST}:${process.env.DB_PORT}`);
      console.log(`\nDefault accounts:`);
      console.log(`  admin@btn.co.id / admin123  (Admin)`);
      console.log(`  user1@btn.co.id / user123   (Member)\n`);
    });
  })
  .catch(err => {
    console.error('❌ Gagal koneksi ke MySQL:', err.message);
    console.error('   Periksa konfigurasi DB_HOST, DB_USER, DB_PASSWORD, DB_NAME di file .env');
    process.exit(1);
  });
