-- ============================================
-- BTN Task Management System — MySQL Init Script
-- Jalankan sekali untuk setup database:
--   mysql -u root -p < init.sql
-- ============================================

CREATE DATABASE IF NOT EXISTS btn_task_management
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE btn_task_management;

-- Buat user khusus (opsional, ganti password sesuai kebutuhan)
-- CREATE USER IF NOT EXISTS 'btn_user'@'localhost' IDENTIFIED BY 'btn_password_2026';
-- GRANT ALL PRIVILEGES ON btn_task_management.* TO 'btn_user'@'localhost';
-- FLUSH PRIVILEGES;

SELECT 'Database btn_task_management siap digunakan.' AS info;
