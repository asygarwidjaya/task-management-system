require('dotenv').config();
const mysql  = require('mysql2/promise');

const pool = mysql.createPool({
  host:               process.env.DB_HOST     || 'localhost',
  port:               parseInt(process.env.DB_PORT || '3306'),
  user:               process.env.DB_USER     || 'root',
  password:           process.env.DB_PASSWORD || '',
  database:           process.env.DB_NAME     || 'btn_task_management',
  waitForConnections: true,
  connectionLimit:    10,
  queueLimit:         0,
  charset:            'utf8mb4',
  timezone:           '+07:00',
});

async function initSchema() {
  const conn = await pool.getConnection();
  try {
    // ── users ─────────────────────────────────────────────────────────
    await conn.query(`
      CREATE TABLE IF NOT EXISTS users (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        name         VARCHAR(150)  NOT NULL,
        email        VARCHAR(191)  NOT NULL UNIQUE,
        password     VARCHAR(255)  NOT NULL,
        role         ENUM('admin','member') NOT NULL DEFAULT 'member',
        avatar_color VARCHAR(20)   DEFAULT '#1D63ED',
        avatar_photo VARCHAR(255)  DEFAULT NULL,
        created_at   DATETIME      DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Migration: add avatar_photo if not exists
    try {
      await conn.query(`ALTER TABLE users ADD COLUMN avatar_photo VARCHAR(255) DEFAULT NULL AFTER avatar_color`);
    } catch(e) { /* column already exists */ }

    // ── tasks ─────────────────────────────────────────────────────────
    await conn.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id               INT AUTO_INCREMENT PRIMARY KEY,
        name             VARCHAR(255)  NOT NULL,
        description      TEXT,
        status           ENUM('TODO','IN_PROGRESS','PENDING_REVIEW','DONE') NOT NULL DEFAULT 'TODO',
        priority         ENUM('Urgent','Normal','Low') NOT NULL DEFAULT 'Normal',
        due_date         DATE,
        assigned_at      DATETIME      DEFAULT NULL,
        assignee_id      INT,
        created_by       INT           NOT NULL,
        completion_note  TEXT,
        completed_at     DATETIME,
        completed_by     INT,
        reviewed_by      INT,
        reviewed_at      DATETIME,
        revision_note    TEXT,
        created_at       DATETIME      DEFAULT CURRENT_TIMESTAMP,
        updated_at       DATETIME      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (assignee_id)  REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by)   REFERENCES users(id),
        FOREIGN KEY (completed_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (reviewed_by)  REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Migration: add assigned_at if not exists
    try {
      await conn.query(`ALTER TABLE tasks ADD COLUMN assigned_at DATETIME DEFAULT NULL AFTER due_date`);
    } catch(e) { /* column already exists */ }

    // ── attachments ───────────────────────────────────────────────────
    await conn.query(`
      CREATE TABLE IF NOT EXISTS attachments (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        task_id       INT           NOT NULL,
        type          ENUM('task','completion') NOT NULL,
        filename      VARCHAR(255)  NOT NULL,
        original_name VARCHAR(255)  NOT NULL,
        mime_type     VARCHAR(100)  NOT NULL,
        size          INT           NOT NULL,
        uploaded_by   INT           NOT NULL,
        uploaded_at   DATETIME      DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (task_id)     REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY (uploaded_by) REFERENCES users(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // ── memos ─────────────────────────────────────────────────────────
    await conn.query(`
      CREATE TABLE IF NOT EXISTS memos (
        id                INT AUTO_INCREMENT PRIMARY KEY,
        memo_number       VARCHAR(100) NOT NULL,
        memo_date         DATE         NOT NULL,
        memo_from         VARCHAR(255) NOT NULL,
        short_description VARCHAR(500) NOT NULL DEFAULT '',
        description       TEXT,
        author_id         INT          NOT NULL,
        created_at        DATETIME     DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // ── memo_attachments ──────────────────────────────────────────────
    await conn.query(`
      CREATE TABLE IF NOT EXISTS memo_attachments (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        memo_id       INT          NOT NULL,
        filename      VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        mime_type     VARCHAR(100) NOT NULL,
        size          INT          NOT NULL,
        uploaded_by   INT          NOT NULL,
        uploaded_at   DATETIME     DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (memo_id)     REFERENCES memos(id) ON DELETE CASCADE,
        FOREIGN KEY (uploaded_by) REFERENCES users(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // ── daily_reports ─────────────────────────────────────────────────
    await conn.query(`
      CREATE TABLE IF NOT EXISTS daily_reports (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        user_id     INT          NOT NULL,
        report_date DATE         NOT NULL,
        content     TEXT         NOT NULL,
        created_at  DATETIME     DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // ── report_attachments ────────────────────────────────────────────
    await conn.query(`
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
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    console.log('✅ Schema siap');
    await seedUsers(conn);
    await seedTasks(conn);
  } finally {
    conn.release();
  }
}

const bcrypt = require('bcryptjs');

async function seedUsers(conn) {
  const [[{ cnt }]] = await conn.query('SELECT COUNT(*) AS cnt FROM users');
  if (cnt > 0) return;
  const h = pw => bcrypt.hashSync(pw, 10);
  const ins = 'INSERT INTO users (name,email,password,role,avatar_color) VALUES (?,?,?,?,?)';
  await conn.query(ins, ['Admin BTN', 'admin@btn.co.id', h('admin123'), 'admin',  '#1D63ED']);
  await conn.query(ins, ['User 1',    'user1@btn.co.id', h('user123'),  'member', '#7C3AED']);
  await conn.query(ins, ['User 2',    'user2@btn.co.id', h('user123'),  'member', '#EA580C']);
  await conn.query(ins, ['User 3',    'user3@btn.co.id', h('user123'),  'member', '#0891B2']);
  await conn.query(ins, ['User 4',    'user4@btn.co.id', h('user123'),  'member', '#BE185D']);
  console.log('✅ Default users seeded');
}

async function seedTasks(conn) {
  const [[{ cnt }]] = await conn.query('SELECT COUNT(*) AS cnt FROM tasks');
  if (cnt > 0) return;
  const [[admin]] = await conn.query('SELECT id FROM users WHERE role="admin" LIMIT 1');
  const [[u1]]    = await conn.query('SELECT id FROM users WHERE email="user1@btn.co.id"');
  const [[u3]]    = await conn.query('SELECT id FROM users WHERE email="user3@btn.co.id"');
  const ins = 'INSERT INTO tasks (name,status,priority,due_date,assignee_id,assigned_at,created_by) VALUES (?,?,?,?,?,NOW(),?)';
  await conn.query(ins, ['Difine Campaign concept', 'TODO', 'Urgent', '2026-03-27', u1.id, admin.id]);
  await conn.query(ins, ['Contact Agency',          'TODO', 'Normal', '2026-03-30', null,  admin.id]);
  await conn.query(ins, ['Schedule First Meeting',  'TODO', 'Normal', '2026-04-02', u3.id, admin.id]);
  await conn.query(ins, ['Difine Campaign concept', 'TODO', 'Normal', '2026-04-06', null,  admin.id]);
  await conn.query(ins, ['Prepare Q2 Budget',       'DONE', 'Urgent', '2026-03-20', u1.id, admin.id]);
  await conn.query(ins, ['Client Presentation',     'DONE', 'Normal', '2026-03-22', u3.id, admin.id]);
  console.log('✅ Default tasks seeded');
}

module.exports = { pool, initSchema };
