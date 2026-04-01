const multer = require('multer');
const path   = require('path');
const fs     = require('fs');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const AVATAR_DIR = path.join(__dirname, '..', 'uploads', 'avatars');
if (!fs.existsSync(AVATAR_DIR)) fs.mkdirSync(AVATAR_DIR, { recursive: true });

function makeStorage(subfolder) {
  return multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = subfolder ? path.join(UPLOAD_DIR, subfolder) : UPLOAD_DIR;
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const unique = Date.now() + '-' + Math.round(Math.random() * 1e6);
      cb(null, unique + path.extname(file.originalname).toLowerCase());
    }
  });
}

const ALLOWED_DOCS = [
  'image/jpeg','image/png','image/gif','image/webp',
  'application/pdf','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain'
];

const ALLOWED_IMAGES = ['image/jpeg','image/png','image/webp','image/gif'];

// General attachment upload (docs + images)
const upload = multer({
  storage: makeStorage(null),
  fileFilter: (req, file, cb) => ALLOWED_DOCS.includes(file.mimetype) ? cb(null,true) : cb(new Error('Tipe file tidak diizinkan.')),
  limits: { fileSize: 10 * 1024 * 1024 }
});

// Avatar upload (images only)
const uploadAvatar = multer({
  storage: makeStorage('avatars'),
  fileFilter: (req, file, cb) => ALLOWED_IMAGES.includes(file.mimetype) ? cb(null,true) : cb(new Error('Hanya file gambar yang diizinkan (JPG, PNG, WebP, GIF).')),
  limits: { fileSize: 3 * 1024 * 1024 } // 3 MB
});

module.exports = { upload, uploadAvatar };
