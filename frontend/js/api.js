const API_BASE = window.location.origin + '/api';

// sessionStorage = per-tab isolation (tiap tab bisa login user berbeda)
function getToken() { return sessionStorage.getItem('btn_token'); }
function setToken(t) { sessionStorage.setItem('btn_token', t); }
function clearToken() { sessionStorage.removeItem('btn_token'); sessionStorage.removeItem('btn_user'); }
function getUser() { try { return JSON.parse(sessionStorage.getItem('btn_user')||'null'); } catch { return null; } }
function setUser(u) { sessionStorage.setItem('btn_user', JSON.stringify(u)); }
function isAdmin() { const u = getUser(); return u && u.role === 'admin'; }

// Returns avatar <img> or initials <div> depending on whether photo exists
function avatarHtml(user, size=34, fontSize=14) {
  const style = `width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex-shrink:0;`;
  if (user && user.avatar_photo) {
    return `<img src="/uploads/${user.avatar_photo}" style="${style}border:2px solid #fff;" onerror="this.outerHTML=avatarInitial('${escHtml(user.name||'?')}','${user.avatar_color||'#334155'}',${size},${fontSize})" />`;
  }
  const initial = (user?.name || '?').charAt(0).toUpperCase();
  const color   = user?.avatar_color || '#334155';
  return `<div style="${style}background:${color};display:flex;align-items:center;justify-content:center;font-size:${fontSize}px;font-weight:700;color:#fff;">${initial}</div>`;
}
function avatarInitial(name, color, size, fontSize) {
  return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;font-size:${fontSize}px;font-weight:700;color:#fff;flex-shrink:0;">${(name||'?').charAt(0).toUpperCase()}</div>`;
}
function escHtml(str) { const d=document.createElement('div');d.textContent=String(str||'');return d.innerHTML; }

async function apiFetch(endpoint, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };

  if (token) headers['Authorization'] = 'Bearer ' + token;
  if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';

  const res = await fetch(API_BASE + endpoint, { ...options, headers });

  const data = await res.json().catch(() => ({}));

  // 🔥 khusus 401
  if (res.status === 401) {
    if (endpoint !== '/auth/login') {
      clearToken();
      showLogin();
      throw new Error('Sesi berakhir.');
    } else {
      // login gagal → tampilkan error dari backend
      throw new Error(data.error || 'Email atau password salah.');
    }
  }

  if (!res.ok) throw new Error(data.error || 'Terjadi kesalahan.');
  return data;
}

const api = {
  login:           (email, pw)  => apiFetch('/auth/login', { method:'POST', body: JSON.stringify({email,password:pw}) }),
  me:              ()           => apiFetch('/auth/me'),
  // tasks – query string support for history filters
  getTasks:        (params={}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch('/tasks' + (q ? '?'+q : ''));
  },
  getStats:        ()           => apiFetch('/tasks/stats'),
  getTask:         (id)         => apiFetch(`/tasks/${id}`),
  createTask:      (fd)         => apiFetch('/tasks', { method:'POST', body: fd }),
  updateTask:      (id, fd)     => apiFetch(`/tasks/${id}`, { method:'PATCH', body: fd }),
  deleteTask:      (id)         => apiFetch(`/tasks/${id}`, { method:'DELETE' }),
  completeTask:    (id, fd)     => apiFetch(`/tasks/${id}/complete`, { method:'POST', body: fd }),
  approveTask:     (id)         => apiFetch(`/tasks/${id}/approve`, { method:'POST', body: JSON.stringify({}) }),
  rejectTask:      (id, note)   => apiFetch(`/tasks/${id}/reject`, { method:'POST', body: JSON.stringify({ revision_note: note }) }),
  deleteAttachment:(id)         => apiFetch(`/tasks/attachments/${id}`, { method:'DELETE' }),
  // users
  getUsers:        ()           => apiFetch('/users'),
  createUser:      (fd)         => apiFetch('/users', { method:'POST', body: fd }),
  updateUser:      (id, fd)     => apiFetch(`/users/${id}`, { method:'PATCH', body: fd }),
  deleteUser:      (id)         => apiFetch(`/users/${id}`, { method:'DELETE' }),
  // memos
  getMemos:        (params={}) => { const q=new URLSearchParams(params).toString(); return apiFetch('/memos'+(q?'?'+q:'')); },
  createMemo:      (fd)         => apiFetch('/memos', { method:'POST', body: fd }),
  deleteMemo:      (id)         => apiFetch(`/memos/${id}`, { method:'DELETE' }),
  deleteMemoAtt:   (id)         => apiFetch(`/memos/attachments/${id}`, { method:'DELETE' }),
  // reports
  getReports:      (params={}) => { const q=new URLSearchParams(params).toString(); return apiFetch('/reports'+(q?'?'+q:'')); },
  createReport:    (fd)         => apiFetch('/reports', { method:'POST', body: fd }),
};