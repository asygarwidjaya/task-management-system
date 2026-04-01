// ═══ STATE ═══
let appUsers      = [];
let appTasks      = [];
let currentPage   = 'home';
let taskFilter    = 'TODO';
let editingTaskId = null;
let editingUserId = null;
let dashRefreshInterval = null; // auto-refresh handle

// ═══ CUSTOM CONFIRM ═══
function showConfirm({ title, message, confirmText='Hapus', confirmClass='btn-confirm-danger', onConfirm }) {
  document.getElementById('confirm-title').textContent  = title;
  document.getElementById('confirm-message').innerHTML  = message;
  const okBtn = document.getElementById('confirm-ok');
  okBtn.textContent = confirmText;
  okBtn.className   = 'btn-modal-action ' + confirmClass;
  document.getElementById('confirm-overlay').classList.add('open');
  const cleanup = () => {
    document.getElementById('confirm-overlay').classList.remove('open');
    document.getElementById('confirm-ok').replaceWith(document.getElementById('confirm-ok').cloneNode(true));
    document.getElementById('confirm-cancel').replaceWith(document.getElementById('confirm-cancel').cloneNode(true));
  };
  document.getElementById('confirm-ok').addEventListener('click', () => { cleanup(); onConfirm(); }, { once:true });
  document.getElementById('confirm-cancel').addEventListener('click', cleanup, { once:true });
}

// ═══ INIT ═══
document.addEventListener('DOMContentLoaded', async () => {
  const user = getUser(), token = getToken();
  if (user && token) {
    showApp(user); navigate('home');
    // Refresh user data from server in background to get latest avatar_photo
    try {
      const fresh = await api.me();
      setUser(fresh);
      showApp(fresh); // re-render topbar with latest photo
    } catch(e) { /* sesi expired akan ditangani apiFetch */ }
  } else showLogin();
});

// ═══ AUTH ═══
function showLogin() {
  document.getElementById('login-page').style.display = 'flex';
  document.getElementById('app').classList.remove('visible');
}
function showApp(user) {
  document.getElementById('login-page').style.display = 'none';
  document.getElementById('app').classList.add('visible');
  document.getElementById('topbar-username').textContent = user.name;
  const av = document.getElementById('topbar-avatar');
  if (user.avatar_photo) {
    av.innerHTML = `<img src="/uploads/${user.avatar_photo}" style="width:38px;height:38px;border-radius:50%;object-fit:cover;" />`;
  } else {
    av.textContent = user.name.charAt(0).toUpperCase();
    av.style.background = user.avatar_color || '#1D63ED';
  }
  document.querySelectorAll('.admin-only').forEach(el => el.style.display = isAdmin() ? '' : 'none');
}
async function doLogin() {
  const email = document.getElementById('login-email').value.trim();
  const pw    = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn   = document.getElementById('btn-login');
  errEl.textContent = '';
  if (!email||!pw) { errEl.textContent='Email dan password wajib diisi.'; return; }
  btn.textContent='Masuk...'; btn.disabled=true;
  try {
    const res = await api.login(email, pw);
    setToken(res.token); setUser(res.user);
    showApp(res.user); navigate('home');
  } catch(e) { errEl.textContent=e.message; }
  finally { btn.textContent='Masuk'; btn.disabled=false; }
}
function doLogout() { clearToken(); showLogin(); document.getElementById('login-email').value=''; document.getElementById('login-password').value=''; }
document.addEventListener('keydown', e => { if(e.key==='Enter'&&document.getElementById('login-page').style.display!=='none') doLogin(); });

// ═══ NAVIGATION ═══
const PAGES = ['home','task','history','report','memo','staff','approval'];
function navigate(page) {
  currentPage = page;

  // Stop dashboard auto-refresh when leaving home
  if (page !== 'home') stopDashRefresh();

  PAGES.forEach(p => { const el=document.getElementById('page-'+p); if(el) el.classList.remove('active'); });
  document.querySelectorAll('.nav-item,.nav-child').forEach(el => el.classList.remove('active'));
  const target = document.getElementById('page-'+page);
  if (target) target.classList.add('active');
  const navEl = document.getElementById('nav-'+page);
  if (navEl) navEl.classList.add('active');
  if (page==='home')     { loadDashboard(); startDashRefresh(); }
  if (page==='task')     loadTaskPage();
  if (page==='history')  loadHistory();
  if (page==='report')   loadReports();
  if (page==='memo')     loadMemos();
  if (page==='staff')    loadStaffPage();
  if (page==='approval') loadApprovalPage();
}

function startDashRefresh() {
  stopDashRefresh(); // clear any existing
  dashRefreshInterval = setInterval(async () => {
    if (currentPage !== 'home') { stopDashRefresh(); return; }
    try {
      const reports = await api.getReports();
      renderReportFeed(reports);
      // Also refresh stats silently
      const stats = await api.getStats();
      refreshStatNumbers(stats);
    } catch(e) { /* silent fail */ }
  }, 15000); // every 15 seconds
}

function stopDashRefresh() {
  if (dashRefreshInterval) {
    clearInterval(dashRefreshInterval);
    dashRefreshInterval = null;
  }
}

function refreshStatNumbers(stats) {
  const totals  = stats.totals;
  const perUser = stats.perUser || [];
  const done    = parseInt(totals.done)           || 0;
  const inProg  = parseInt(totals.in_progress)    || 0;
  const review  = parseInt(totals.pending_review) || 0;
  const todo    = parseInt(totals.todo)            || 0;
  const totalNotDone = todo + inProg + review;
  const elDone    = document.getElementById('stat-done');
  const elNotDone = document.getElementById('stat-notdone');
  const elMembers = document.getElementById('stat-members');
  if (elDone)    animateCount(elDone,    parseInt(elDone.textContent)||0,    done);
  if (elNotDone) animateCount(elNotDone, parseInt(elNotDone.textContent)||0, totalNotDone);
  if (elMembers) animateCount(elMembers, parseInt(elMembers.textContent)||0, perUser.length);
  renderDonutChart({ done, todo, inProg, review });
  renderProgressTable(perUser);
}

function animateCount(el, from, to) {
  if (from === to) return;
  const diff = to - from;
  const steps = 20;
  let step = 0;
  const timer = setInterval(() => {
    step++;
    el.textContent = Math.round(from + (diff * step / steps));
    if (step >= steps) { el.textContent = to; clearInterval(timer); }
  }, 30);
}
function toggleGroup(name) {
  const c=document.getElementById('children-'+name), ch=document.getElementById('chevron-'+name), h=document.getElementById('nav-group-'+name);
  if(c) c.classList.toggle('open'); if(ch) ch.classList.toggle('open'); if(h) h.classList.toggle('open');
}

// ═══ DASHBOARD ═══
async function loadDashboard() {
  // Set date
  const dateEl = document.getElementById('dash-date');
  if (dateEl) {
    const now = new Date();
    const days = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
    const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
    dateEl.textContent = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
  }
  try {
    const [stats, reports] = await Promise.all([api.getStats(), api.getReports()]);
    const totals = stats.totals;
    const perUser = stats.perUser || [];

    // Stat cards
    const done    = parseInt(totals.done)           || 0;
    const inProg  = parseInt(totals.in_progress)    || 0;
    const review  = parseInt(totals.pending_review) || 0;
    const todo    = parseInt(totals.todo)            || 0;
    const totalNotDone = todo + inProg + review;

    const elDone    = document.getElementById('stat-done');
    const elNotDone = document.getElementById('stat-notdone');
    const elMembers = document.getElementById('stat-members');
    if (elDone)    elDone.textContent    = done;
    if (elNotDone) elNotDone.textContent = totalNotDone;
    if (elMembers) elMembers.textContent = perUser.length;

    // Approval badge
    if (isAdmin() && review > 0) {
      const badge = document.getElementById('approval-badge');
      if (badge) { badge.textContent = review; badge.style.display = 'inline-block'; }
    }

    // Progress table
    renderProgressTable(perUser);

    // Donut chart — pass all 4 segments correctly
    renderDonutChart({ done, todo, inProg, review });

    // Daily report feed
    renderReportFeed(reports);

  } catch(e) { console.error(e); }
}

function renderProgressTable(perUser) {
  const wrap = document.getElementById('progress-member-rows');
  if (!wrap) return;
  if (!perUser || !perUser.length) {
    wrap.innerHTML = '<div class="dash-loading">Belum ada data anggota.</div>';
    return;
  }
  // Define bar colors cycling
  const barColors = ['#A855F7','#FB923C','#818CF8','#22C55E','#F472B6','#38BDF8'];
  wrap.innerHTML = perUser.map((u, i) => {
    const done  = parseInt(u.done)     || 0;
    const nd    = parseInt(u.not_done) || 0;
    const total = parseInt(u.total)    || 0;
    const pct   = total > 0 ? Math.round((done / total) * 100) : 0;
    const color = u.avatar_color || barColors[i % barColors.length];
    const avHtml = u.avatar_photo
      ? `<img src="/uploads/${u.avatar_photo}" class="prog-avatar-img" />`
      : `<div class="prog-avatar-init" style="background:${color}">${u.name.charAt(0).toUpperCase()}</div>`;
    return `<div class="progress-member-row">
      <div class="prog-name-cell">${avHtml}<span class="prog-name">${escapeHtml(u.name)}</span></div>
      <div class="prog-bar-cell">
        <div class="prog-bar-track">
          <div class="prog-bar-fill" style="width:${pct}%;background:${color}"></div>
        </div>
      </div>
      <div class="prog-stat done-stat">${done}</div>
      <div class="prog-stat nd-stat">${nd}</div>
    </div>`;
  }).join('');
}

function renderDonutChart({ done, todo, inProg, review }) {
  const circ = 2 * Math.PI * 44; // r=44, ≈276.46
  const total = done + todo + inProg + review;

  // Update legend values
  const legDone    = document.getElementById('leg-done');
  const legNotdone = document.getElementById('leg-notdone');
  const legInprog  = document.getElementById('leg-inprog');
  const legReview  = document.getElementById('leg-review');
  if (legDone)    legDone.textContent    = done;
  if (legNotdone) legNotdone.textContent = todo;
  if (legInprog)  legInprog.textContent  = inProg;
  if (legReview)  legReview.textContent  = review;

  if (total === 0) return;

  // Correct multi-segment donut using stroke-dashoffset only (no transform mixing)
  // Each circle starts at top (transform="rotate(-90 60 60)" is fixed in HTML)
  // dashoffset shifts the start: offset = circ - sum_of_previous_lengths
  const segments = [
    { id: 'donut-done',    val: done   },
    { id: 'donut-notdone', val: todo   },
    { id: 'donut-inprog',  val: inProg },
    { id: 'donut-review',  val: review },
  ];

  let accumulated = 0;
  segments.forEach(seg => {
    const el = document.getElementById(seg.id);
    if (!el) return;
    const len = (seg.val / total) * circ;
    el.setAttribute('stroke-dasharray', `${len.toFixed(3)} ${(circ - len).toFixed(3)}`);
    el.setAttribute('stroke-dashoffset', (circ - accumulated).toFixed(3));
    // Remove any inline transform (rotation handled by HTML attribute)
    el.style.transform = '';
    el.style.transformOrigin = '';
    accumulated += len;
  });
}

function renderReportFeed(reports) {
  const wrap = document.getElementById('dash-report-feed');
  if (!wrap) return;
  if (!reports || !reports.length) {
    wrap.innerHTML = '<div class="dash-loading">Belum ada laporan.</div>';
    return;
  }
  const recent = reports.slice(0, 3); // show max 3 latest
  const newHtml = recent.map((r, idx) => {
    const color = r.avatar_color || '#334155';
    const avHtml = r.avatar_photo
      ? `<img src="/uploads/${r.avatar_photo}" class="feed-avatar-img" />`
      : `<div class="feed-avatar-init" style="background:${color}">${r.user_name.charAt(0).toUpperCase()}</div>`;
    const timeAgo = relativeTime(r.created_at);
    const isNew = idx === 0; // highlight the newest
    return `<div class="report-feed-item${isNew ? ' feed-item-new' : ''}" data-report-id="${r.id}">
      <div class="feed-dot" style="background:${color}"></div>
      <div class="feed-body">
        <div class="feed-header">${avHtml}<span class="feed-name">${escapeHtml(r.user_name)}</span><span class="feed-action">mengupload report</span></div>
        <div class="feed-time">${timeAgo}</div>
        <div class="feed-content">${escapeHtml(r.content).substring(0,120)}${r.content.length > 120 ? '...' : ''}</div>
      </div>
    </div>`;
  }).join('');

  // Check if top item changed (new report submitted)
  const firstExisting = wrap.querySelector('[data-report-id]');
  const firstNewId = recent[0]?.id;
  const hasNewItem = firstExisting && parseInt(firstExisting.dataset.reportId) !== firstNewId;

  wrap.innerHTML = newHtml;

  // Animate fade-in for all items on first load or when new item arrives
  if (!firstExisting || hasNewItem) {
    wrap.querySelectorAll('.report-feed-item').forEach((el, i) => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      setTimeout(() => {
        el.style.transition = 'opacity .35s ease, transform .35s ease';
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      }, i * 60);
    });
  }
}

function relativeTime(dateStr) {
  if (!dateStr) return '';
  const diff = Math.floor((Date.now() - new Date(dateStr)) / 1000);
  if (diff < 60)    return 'Baru saja';
  if (diff < 3600)  return `${Math.floor(diff/60)} menit yang lalu`;
  if (diff < 86400) return `${Math.floor(diff/3600)} jam yang lalu`;
  return `${Math.floor(diff/86400)} hari yang lalu`;
}

// ═══ TASK PAGE ═══
async function loadTaskPage() {
  try {
    [appUsers, appTasks] = await Promise.all([api.getUsers(), api.getTasks({ status: taskFilter })]);
    renderTaskTable(appTasks);
    populateAssigneeDropdown(appUsers);
  } catch(e) { showToast(e.message,'error'); }
}
function setTaskFilter(filter) {
  taskFilter = filter;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('filter-'+filter.toLowerCase());
  if(btn) btn.classList.add('active');
  loadTaskPage();
}
function toggleTaskList() {
  const table=document.getElementById('task-table'), ch=document.getElementById('task-chevron');
  const vis=table.style.display!=='none';
  table.style.display=vis?'none':''; ch.style.transform=vis?'rotate(-90deg)':'';
}
function renderTaskTable(tasks) {
  const container = document.getElementById('task-rows');
  container.innerHTML = '';
  if(!tasks||!tasks.length) {
    container.innerHTML='<div style="padding:32px;text-align:center;color:#999;font-size:14px;">Belum ada task di kategori ini.</div>';
    return;
  }
  tasks.forEach(t => renderTaskRow(t, container));
}

function renderTaskRow(t, container) {
  const isDone=t.status==='DONE', isPending=t.status==='PENDING_REVIEW', isInProgress=t.status==='IN_PROGRESS';
  const hasRevision = t.revision_note && t.status==='TODO';

  const flagHtml = t.priority==='Urgent'
    ? `<span style="color:#E63946;font-size:12px;font-weight:600;">🚩 Urgent</span>`
    : `<span style="color:#1D63ED;font-size:12px;font-weight:600;">🔵 Normal</span>`;

  const attCount = t.attachments?.task?.length||0;
  const attBadge = attCount>0 ? `<span class="att-badge" title="${attCount} lampiran">📎 ${attCount}</span>` : '';

  let statusPill = '';
  if (isPending)     statusPill=`<div><span class="status-pill pending">⏳ Menunggu Persetujuan</span></div>`;
  else if (isDone)   statusPill=`<div><span class="status-pill done-pill">✅ Selesai</span></div>`;
  else if (isInProgress) statusPill=`<div><span class="status-pill in-progress-pill">🔄 In Progress</span></div>`;

  const revisionBanner = hasRevision ? `
    <div class="revision-banner">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      <strong>Revisi:</strong> ${escapeHtml(t.revision_note)}
    </div>` : '';

  // Tanggal diberikan
  const assignedFmt = t.assigned_at ? formatDateTime(t.assigned_at) : '-';
  // Tanggal selesai (reviewed_at = saat admin approve)
  const doneFmt = t.reviewed_at ? formatDateTime(t.reviewed_at) : '-';

  let actions = '';
  if (isInProgress && t.assignee_id) {
    actions+=`<button class="btn-complete" onclick="openCompleteModal(${t.id})">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> Selesai
    </button>`;
  }
  actions+=`<button class="btn-icon-sm" onclick="openEditTask(${t.id})" title="Edit">✏️</button>`;
  actions+=`<button class="btn-icon-sm btn-delete-red" data-id="${t.id}" data-name="${escapeHtml(t.name)}" onclick="confirmDeleteTask(this.dataset.id,this.dataset.name)" title="Hapus">🗑️</button>`;

  const checkClass = isDone?'done':isPending?'pending-check':'';
  const checkIcon  = isDone?`<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>`
    :isPending?`<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`:'';

  // Assignee avatar (photo or initial)
  const assigneeAvHtml = t.assignee_id
    ? (t.assignee_photo
        ? `<img src="/uploads/${t.assignee_photo}" class="assignee-avatar" title="${t.assignee_name}" />`
        : `<div class="assignee-avatar" style="background:${t.assignee_color||'#ccc'}" title="${t.assignee_name}">${t.assignee_name.charAt(0)}</div>`)
    : `<div class="assignee-add" onclick="openEditTask(${t.id})" title="Belum ada assignee">+</div>`;

  const col1 = `<div class="task-name-cell">
    <div class="task-check ${checkClass}" style="flex-shrink:0;">${checkIcon}</div>
    <div>
      <div class="task-name ${isDone?'done-text':''}">${escapeHtml(t.name)} ${attBadge}</div>
      ${statusPill}
      <div class="task-date-info">📅 Diberikan: ${assignedFmt}${isDone?` · ✅ Selesai: ${doneFmt}`:''}</div>
    </div>
  </div>`;
  const col2 = assigneeAvHtml;
  const col3 = `<div class="due-date ${isDuePast(t.due_date)&&!isDone?'overdue':''}">${t.due_date?formatDate(t.due_date):'-'}</div>`;
  const col4 = `<div class="priority-badge">${flagHtml}</div>`;
  const col5 = `<div class="task-actions">${actions}</div>`;

  container.innerHTML += `
    <div class="task-row${hasRevision?' has-revision':''}" id="row-${t.id}">
      ${revisionBanner}
      <div class="task-row-inner">${col1}${col2}${col3}${col4}${col5}</div>
    </div>`;
}

function populateAssigneeDropdown(users) {
  const sel=document.getElementById('modal-assignee'), saved=sel.value;
  sel.innerHTML='<option value="">Pilih assignee...</option>';
  (users||[]).forEach(u => { sel.innerHTML+=`<option value="${u.id}">${escapeHtml(u.name)}</option>`; });
  sel.value=saved;
}

// ═══ ADD/EDIT TASK MODAL ═══
function openModal() {
  editingTaskId=null;
  document.getElementById('modal-title').textContent='Tambah Task Baru';
  ['modal-name','modal-desc'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('modal-assignee').value='';
  document.getElementById('modal-priority').value='Normal';
  document.getElementById('modal-status').value='TODO';
  const d=new Date();d.setDate(d.getDate()+1);
  document.getElementById('modal-date').value=d.toISOString().split('T')[0];
  document.getElementById('task-att-preview').innerHTML='';
  document.getElementById('modal-attachments').value='';
  document.getElementById('modal-overlay').classList.add('open');
  setTimeout(()=>document.getElementById('modal-name').focus(),50);
}
async function openEditTask(id) {
  try {
    const task=await api.getTask(id);
    editingTaskId=id;
    document.getElementById('modal-title').textContent='Edit Task';
    document.getElementById('modal-name').value=task.name||'';
    document.getElementById('modal-desc').value=task.description||'';
    document.getElementById('modal-assignee').value=task.assignee_id||'';
    document.getElementById('modal-priority').value=task.priority||'Normal';
    document.getElementById('modal-status').value=task.status||'TODO';
    document.getElementById('modal-date').value=task.due_date?task.due_date.split('T')[0]:'';
    document.getElementById('modal-attachments').value='';
    const preview=document.getElementById('task-att-preview');
    preview.innerHTML='';
    (task.attachments?.task||[]).forEach(a=>{preview.innerHTML+=buildAttachmentChip(a,true);});
    document.getElementById('modal-overlay').classList.add('open');
  } catch(e){showToast(e.message,'error');}
}
function closeModal(){document.getElementById('modal-overlay').classList.remove('open');editingTaskId=null;}
function handleOverlayClick(e){if(e.target===e.currentTarget)closeModal();}
function previewFiles(inputId,previewId) {
  const files=document.getElementById(inputId).files;
  const preview=document.getElementById(previewId);
  preview.innerHTML='';
  for(const f of files){
    const chip=document.createElement('div');chip.className='att-chip';
    chip.innerHTML=`${getFileIcon(f.type)} <span>${escapeHtml(f.name)}</span> <span class="att-size">${formatSize(f.size)}</span>`;
    preview.appendChild(chip);
  }
}
async function saveTask() {
  const name=document.getElementById('modal-name').value.trim();
  if(!name){showToast('Nama task wajib diisi.','error');return;}
  const fd=new FormData();
  fd.append('name',name);
  const desc=document.getElementById('modal-desc').value.trim();
  if(desc) fd.append('description',desc);
  const assignee=document.getElementById('modal-assignee').value;
  if(assignee) fd.append('assignee_id',assignee);
  fd.append('priority',document.getElementById('modal-priority').value);
  fd.append('status',document.getElementById('modal-status').value);
  const due=document.getElementById('modal-date').value;
  if(due) fd.append('due_date',due);
  for(const f of document.getElementById('modal-attachments').files) fd.append('attachments',f);
  try {
    if(editingTaskId){await api.updateTask(editingTaskId,fd);showToast('Task diperbarui.','success');}
    else{await api.createTask(fd);showToast('Task ditambahkan.','success');}
    closeModal();await loadTaskPage();
  } catch(e){showToast(e.message,'error');}
}
function confirmDeleteTask(id,name) {
  showConfirm({title:'Hapus Task',message:`Apakah Anda yakin ingin menghapus task <strong>"${escapeHtml(name)}"</strong>?<br><span style="font-size:12px;color:#999;">Aksi ini tidak dapat dibatalkan.</span>`,
    confirmText:'Ya, Hapus',confirmClass:'btn-confirm-danger',
    onConfirm:async()=>{try{await api.deleteTask(id);showToast('Task berhasil dihapus.','success');await loadTaskPage();}catch(e){showToast(e.message,'error');}}});
}

// ═══ COMPLETE TASK ═══
let completingTaskId=null;
function openCompleteModal(id){
  completingTaskId=id;
  document.getElementById('complete-note').value='';
  document.getElementById('complete-att-preview').innerHTML='';
  document.getElementById('complete-attachments').value='';
  document.getElementById('complete-modal-overlay').classList.add('open');
  setTimeout(()=>document.getElementById('complete-note').focus(),50);
}
function closeCompleteModal(){document.getElementById('complete-modal-overlay').classList.remove('open');completingTaskId=null;}
function handleCompleteOverlayClick(e){if(e.target===e.currentTarget)closeCompleteModal();}
async function submitComplete(){
  const note=document.getElementById('complete-note').value.trim();
  if(!note){showToast('Catatan penyelesaian wajib diisi.','error');return;}
  const fd=new FormData();fd.append('completion_note',note);
  for(const f of document.getElementById('complete-attachments').files) fd.append('attachments',f);
  try{await api.completeTask(completingTaskId,fd);showToast('Task dikirim untuk persetujuan admin! ⏳','success');closeCompleteModal();await loadTaskPage();}
  catch(e){showToast(e.message,'error');}
}

// ═══ APPROVAL ═══
async function loadApprovalPage(){
  if(!isAdmin()){navigate('home');return;}
  try{
    const tasks=await api.getTasks({status:'PENDING_REVIEW'});
    renderApprovalList(tasks);
    const badge=document.getElementById('approval-badge');
    if(badge){badge.textContent=tasks.length;badge.style.display=tasks.length?'inline-block':'none';}
  }catch(e){showToast(e.message,'error');}
}
function renderApprovalList(tasks){
  const wrap=document.getElementById('approval-list');
  wrap.innerHTML='';
  if(!tasks||!tasks.length){wrap.innerHTML='<div class="empty-state" style="padding:48px;text-align:center;color:#bbb;">Tidak ada task yang menunggu persetujuan 🎉</div>';return;}
  tasks.forEach(t=>{
    const dueFmt=t.due_date?formatDate(t.due_date):'-';
    const assignedFmt=t.assigned_at?formatDateTime(t.assigned_at):'-';
    const compAtts=t.attachments?.completion||[], taskAtts=t.attachments?.task||[];
    const compAttHtml=compAtts.map(a=>`<a href="/uploads/${a.filename}" target="_blank" class="att-link">${getFileIcon(a.mime_type)} ${escapeHtml(a.original_name)}</a>`).join('');
    const taskAttHtml=taskAtts.map(a=>`<a href="/uploads/${a.filename}" target="_blank" class="att-link">${getFileIcon(a.mime_type)} ${escapeHtml(a.original_name)}</a>`).join('');
    wrap.innerHTML+=`<div class="approval-card" id="approval-${t.id}">
      <div class="approval-card-header">
        <div>
          <div class="approval-task-name">${escapeHtml(t.name)}</div>
          <div class="approval-meta">
            <span>Assignee: <strong>${t.assignee_name||'—'}</strong></span>
            <span>Due: ${dueFmt}</span>
            <span>Diberikan: ${assignedFmt}</span>
            <span>Selesai: ${t.completed_at?formatDateTime(t.completed_at):'—'}</span>
          </div>
        </div>
        <span class="status-pill pending">⏳ Menunggu Persetujuan</span>
      </div>
      ${t.description?`<div class="approval-section-label">Deskripsi Task</div><div class="approval-text">${escapeHtml(t.description)}</div>`:''}
      ${taskAttHtml?`<div class="approval-section-label">📎 Lampiran Task</div><div class="att-links-row">${taskAttHtml}</div>`:''}
      ${t.completion_note?`<div class="approval-section-label">📝 Catatan Penyelesaian</div><div class="approval-text">${escapeHtml(t.completion_note)}</div>`:''}
      ${compAttHtml?`<div class="approval-section-label">📎 Bukti Penyelesaian</div><div class="att-links-row">${compAttHtml}</div>`:''}
      <div class="approval-actions">
        <button class="btn-approve" onclick="approveTask(${t.id})"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> Setujui — Selesai</button>
        <button class="btn-reject" onclick="openRejectModal(${t.id})"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> Perlu Revisi</button>
      </div></div>`;
  });
}
async function approveTask(id){
  showConfirm({title:'Setujui Task',message:'Setujui task ini?<br><span style="font-size:12px;color:#999;">Status berubah menjadi <strong>DONE</strong>.</span>',
    confirmText:'Ya, Setujui',confirmClass:'btn-confirm-success',
    onConfirm:async()=>{try{await api.approveTask(id);showToast('Task disetujui! ✅','success');await loadApprovalPage();updateApprovalBadge();}catch(e){showToast(e.message,'error');}}});
}
let rejectingTaskId=null;
function openRejectModal(id){rejectingTaskId=id;document.getElementById('reject-note').value='';document.getElementById('reject-modal-overlay').classList.add('open');setTimeout(()=>document.getElementById('reject-note').focus(),50);}
function closeRejectModal(){document.getElementById('reject-modal-overlay').classList.remove('open');rejectingTaskId=null;}
function handleRejectOverlayClick(e){if(e.target===e.currentTarget)closeRejectModal();}
async function submitReject(){
  const note=document.getElementById('reject-note').value.trim();
  if(!note){showToast('Catatan revisi wajib diisi.','error');return;}
  try{await api.rejectTask(rejectingTaskId,note);showToast('Task dikembalikan untuk revisi. 🔄','success');closeRejectModal();await loadApprovalPage();updateApprovalBadge();}
  catch(e){showToast(e.message,'error');}
}
async function updateApprovalBadge(){
  try{const stats=await api.getStats();const count=stats.totals.pending_review||0;const badge=document.getElementById('approval-badge');if(badge){badge.textContent=count;badge.style.display=count?'inline-block':'none';}}catch{}
}

// ═══ TASK HISTORY ═══
async function loadHistory() {
  try {
    // Populate user filter
    const users = await api.getUsers();
    const sel = document.getElementById('hist-filter-user');
    sel.innerHTML = '<option value="">Semua Staff</option>';
    users.filter(u=>u.role==='member').forEach(u => { sel.innerHTML+=`<option value="${u.id}">${escapeHtml(u.name)}</option>`; });

    await applyHistoryFilter();
  } catch(e) { showToast(e.message,'error'); }
}

async function applyHistoryFilter() {
  const params = { status: 'DONE' };
  const completedFrom = document.getElementById('hist-filter-completed-from').value;
  const completedTo   = document.getElementById('hist-filter-completed-to').value;
  const assignedFrom  = document.getElementById('hist-filter-assigned-from').value;
  const assignedTo    = document.getElementById('hist-filter-assigned-to').value;
  const userId        = document.getElementById('hist-filter-user').value;
  if (completedFrom) params.completed_from = completedFrom;
  if (completedTo)   params.completed_to   = completedTo;
  if (assignedFrom)  params.assigned_from  = assignedFrom;
  if (assignedTo)    params.assigned_to    = assignedTo;
  if (userId)        params.assignee_id    = userId;

  const tasks = await api.getTasks(params);
  const wrap  = document.getElementById('history-list');
  wrap.innerHTML = '';
  if (!tasks||!tasks.length) { wrap.innerHTML='<div class="empty-state">Tidak ada task yang sesuai filter.</div>'; return; }

  tasks.forEach(t => {
    const compAtts=t.attachments?.completion||[];
    const attHtml=compAtts.map(a=>`<a href="/uploads/${a.filename}" target="_blank" class="att-link-sm">${getFileIcon(a.mime_type)} ${escapeHtml(a.original_name)}</a>`).join('');
    const assignedFmt  = t.assigned_at ? formatDateTime(t.assigned_at) : '-';
    const completedFmt = t.completed_at ? formatDateTime(t.completed_at) : '-';
    const approvedFmt  = t.reviewed_at ? formatDateTime(t.reviewed_at) : '-';
    const avHtml = t.assignee_photo
      ? `<img src="/uploads/${t.assignee_photo}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;flex-shrink:0;" />`
      : `<div style="width:28px;height:28px;border-radius:50%;background:${t.assignee_color||'#ccc'};display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;flex-shrink:0;">${(t.assignee_name||'?').charAt(0)}</div>`;
    
    wrap.innerHTML+=`<div class="history-card">
      <div class="history-card-top">
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="task-check done" style="width:18px;height:18px;border-radius:50%;background:#22C55E;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div>
            <div style="font-size:14px;font-weight:600;color:#444;text-decoration:line-through;">${escapeHtml(t.name)}</div>
            <div style="font-size:11px;color:#bbb;margin-top:1px;">Priority: ${t.priority}</div>
          </div>
        </div>
        <span class="status-pill done-pill" style="flex-shrink:0;">✅ Selesai</span>
      </div>
      <div class="history-dates">
        <div class="history-date-item">
          <span class="history-date-label">👤 Assignee</span>
          <span class="history-date-value" style="display:flex;align-items:center;gap:5px;">${avHtml} ${escapeHtml(t.assignee_name||'Unassigned')}</span>
        </div>
        <div class="history-date-item">
          <span class="history-date-label">📅 Tanggal Diberikan</span>
          <span class="history-date-value">${assignedFmt}</span>
        </div>
        <div class="history-date-item">
          <span class="history-date-label">📝 Diselesaikan oleh ${escapeHtml(t.assignee_name || 'Unknown')} </span>
          <span class="history-date-value" style="color:#2563EB;font-weight:600;">
            ${completedFmt}
          </span>
        </div>
        <div class="history-date-item">
          <span class="history-date-label">✅ Tanggal Selesai</span>
          <span class="history-date-value" style="color:#16A34A;font-weight:600;">${approvedFmt}</span>
        </div>
        ${t.reviewed_by_name?`<div class="history-date-item"><span class="history-date-label">👍 Disetujui oleh</span><span class="history-date-value">${escapeHtml(t.reviewed_by_name)}</span></div>`:''}
      </div>
      ${t.completion_note?`<div style="font-size:12px;color:#888;margin-top:8px;padding:8px 10px;background:#f9f9f9;border-radius:6px;">📝 ${escapeHtml(t.completion_note)}</div>`:''}
      ${attHtml?`<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">${attHtml}</div>`:''}
    </div>`;
  });
}

function resetHistoryFilter() {
  ['hist-filter-completed-from','hist-filter-completed-to','hist-filter-assigned-from','hist-filter-assigned-to'].forEach(id=>{document.getElementById(id).value='';});
  document.getElementById('hist-filter-user').value='';
  applyHistoryFilter();
}

// ═══ REPORTS ═══
async function loadReports(){
  // Populate year dropdown
  try {
    const all = await api.getReports();
    const years = [...new Set(all.map(r => new Date(r.report_date).getFullYear()))].sort((a,b)=>b-a);
    const sel = document.getElementById('report-filter-year');
    if (sel) {
      const saved = sel.value;
      sel.innerHTML = '<option value="">Semua Tahun</option>';
      years.forEach(y => sel.innerHTML += `<option value="${y}"${y==saved?' selected':''}>${y}</option>`);
    }
  } catch(e) {}
  await applyReportFilter();
}
async function applyReportFilter(){
  const month = document.getElementById('report-filter-month')?.value || '';
  let year  = document.getElementById('report-filter-year')?.value  || '';

  // Jika hanya pilih bulan, beri default tahun saat ini agar hasil lazimnya sesuai ekspektasi user
  if (month && !year) {
    const currentYear = new Date().getFullYear();
    year = currentYear.toString();
    const yearSel = document.getElementById('report-filter-year');
    if (yearSel) yearSel.value = year;
  }

  const params = {};
  if (month) params.month = month;
  if (year)  params.year  = year;
  try{
    const reports = await api.getReports(params);
    renderReportList(reports);
    const countEl = document.getElementById('report-result-count');
    if (countEl) {
      const mNames=['','Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
      const label = [month ? mNames[parseInt(month)] : '', year].filter(Boolean).join(' ');
      countEl.textContent = `${reports.length} laporan${label ? ' — ' + label : ''}`;
    }
  }catch(e){showToast(e.message,'error');}
}
function resetReportFilter(){
  const m = document.getElementById('report-filter-month');
  const y = document.getElementById('report-filter-year');
  if (m) m.value = '';
  if (y) y.value = '';
  applyReportFilter();
}
function renderReportList(reports){
  const wrap=document.getElementById('report-list');wrap.innerHTML='';
  if(!reports||!reports.length){wrap.innerHTML='<div class="empty-state">Belum ada laporan untuk periode ini.</div>';return;}
  reports.forEach(r=>{
    const attHtml=(r.attachments||[]).map(a=>`<a href="/uploads/${a.filename}" target="_blank" class="att-link">${getFileIcon(a.mime_type)} ${escapeHtml(a.original_name)}</a>`).join('');
    wrap.innerHTML+=`<div class="report-card">
      <div class="report-header">
        <div style="display:flex;align-items:center;gap:10px;">
          ${r.avatar_photo?`<img src="/uploads/${r.avatar_photo}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;"/>`:`<div class="user-card-avatar" style="background:${r.avatar_color||'#334155'};width:32px;height:32px;font-size:13px;">${r.user_name.charAt(0)}</div>`}
          <div><div style="font-size:13px;font-weight:600;">${escapeHtml(r.user_name)}</div><div style="font-size:11px;color:#999;">${formatDate(r.report_date)}</div></div>
        </div>
      </div>
      <div class="report-content">${escapeHtml(r.content)}</div>
      ${attHtml?`<div class="report-att-row">${attHtml}</div>`:''}
    </div>`;
  });
}
async function submitReport(){
  const date=document.getElementById('report-date').value,content=document.getElementById('report-content').value.trim();
  const files=document.getElementById('report-attachments').files;
  if(!date||!content){showToast('Tanggal dan isi laporan wajib diisi.','error');return;}
  const fd=new FormData();fd.append('report_date',date);fd.append('content',content);
  for(const f of files) fd.append('attachments',f);
  try{
    await api.createReport(fd);
    document.getElementById('report-date').value='';document.getElementById('report-content').value='';
    document.getElementById('report-attachments').value='';document.getElementById('report-att-preview').innerHTML='';
    showToast('Laporan disimpan.','success');
    await loadReports();
    try { const reports=await api.getReports(); renderReportFeed(reports); } catch(e){}
  }catch(e){showToast(e.message,'error');}
}

// ═══ MEMOS ═══
async function loadMemos(){
  // Populate year dropdown
  try {
    const all = await api.getMemos();
    const years = [...new Set(all.map(m => new Date(m.memo_date).getFullYear()))].sort((a,b)=>b-a);
    const sel = document.getElementById('memo-filter-year');
    if (sel) {
      const saved = sel.value;
      sel.innerHTML = '<option value="">Semua Tahun</option>';
      years.forEach(y => sel.innerHTML += `<option value="${y}"${y==saved?' selected':''}>${y}</option>`);
    }
  } catch(e) {}
  await applyMemoFilter();
}
async function applyMemoFilter(){
  const month = document.getElementById('memo-filter-month')?.value || '';
  let year  = document.getElementById('memo-filter-year')?.value  || '';

  if (month && !year) {
    const currentYear = new Date().getFullYear();
    year = currentYear.toString();
    const yearSel = document.getElementById('memo-filter-year');
    if (yearSel) yearSel.value = year;
  }

  const params = {};
  if (month) params.month = month;
  if (year)  params.year  = year;
  try{
    const memos = await api.getMemos(params);
    renderMemoList(memos);
    const countEl = document.getElementById('memo-result-count');
    if (countEl) {
      const mNames=['','Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
      const label = [month ? mNames[parseInt(month)] : '', year].filter(Boolean).join(' ');
      countEl.textContent = `${memos.length} memo${label ? ' — ' + label : ''}`;
    }
  }catch(e){showToast(e.message,'error');}
}
function resetMemoFilter(){
  const m = document.getElementById('memo-filter-month');
  const y = document.getElementById('memo-filter-year');
  if (m) m.value = '';
  if (y) y.value = '';
  applyMemoFilter();
}
function renderMemoList(memos){
  const wrap=document.getElementById('memo-list');wrap.innerHTML='';
  if(!memos||!memos.length){wrap.innerHTML='<div class="empty-state">Belum ada memo untuk periode ini.</div>';return;}
  memos.forEach(m=>{
    const attHtml=(m.attachments||[]).map(a=>`<a href="/uploads/${a.filename}" target="_blank" class="att-link">${getFileIcon(a.mime_type)} ${escapeHtml(a.original_name)}</a>`).join('');
    wrap.innerHTML+=`<div class="memo-card">
      <div class="memo-card-header">
        <div class="memo-card-meta-row">
          <span class="memo-number-badge">📋 ${escapeHtml(m.memo_number)}</span>
          <span class="memo-date-badge">📅 ${formatDate(m.memo_date)}</span>
        </div>
        <button class="btn-icon-sm btn-delete-red" data-id="${m.id}" data-name="${escapeHtml(m.memo_number)}" onclick="confirmDeleteMemo(this.dataset.id,this.dataset.name)" title="Hapus">🗑️</button>
      </div>
      <div class="memo-from"><span class="memo-from-label">Dari:</span><span class="memo-from-value">${escapeHtml(m.memo_from)}</span></div>
      ${m.description?`<div class="memo-desc-full">${escapeHtml(m.description)}</div>`:''}
      ${attHtml?`<div class="memo-att-row">${attHtml}</div>`:''}
      <div class="memo-footer"><div style="display:flex;align-items:center;gap:6px;">
        <div class="user-card-avatar" style="background:${m.avatar_color||'#334155'};width:22px;height:22px;font-size:10px;">${m.author_name.charAt(0)}</div>
        <span style="font-size:11px;color:#bbb;">${escapeHtml(m.author_name)} · ${formatDateTime(m.created_at)}</span>
      </div></div>
    </div>`;
  });
}
async function submitMemo(){
  const memo_number=document.getElementById('memo-number').value.trim();
  const memo_date=document.getElementById('memo-date').value;
  const memo_from=document.getElementById('memo-from').value.trim();
  const description=document.getElementById('memo-desc').value.trim();
  const files=document.getElementById('memo-attachments').files;
  if(!memo_number){showToast('No memo wajib diisi.','error');return;}
  if(!memo_date){showToast('Tanggal memo wajib diisi.','error');return;}
  if(!memo_from){showToast('Memo dari wajib diisi.','error');return;}
  const fd=new FormData();
  fd.append('memo_number',memo_number);fd.append('memo_date',memo_date);fd.append('memo_from',memo_from);
  fd.append('short_description',memo_from);
  if(description) fd.append('description',description);
  for(const f of files) fd.append('attachments',f);
  try{
    await api.createMemo(fd);
    ['memo-number','memo-date','memo-from','memo-desc'].forEach(id=>document.getElementById(id).value='');
    document.getElementById('memo-attachments').value='';document.getElementById('memo-att-preview').innerHTML='';
    showToast('Memo berhasil disimpan.','success');await loadMemos();
  }catch(e){showToast(e.message,'error');}
}
function confirmDeleteMemo(id,number){
  showConfirm({title:'Hapus Memo',message:`Hapus memo <strong>${escapeHtml(number)}</strong>?<br><span style="font-size:12px;color:#999;">Semua lampiran juga akan dihapus.</span>`,
    confirmText:'Ya, Hapus',confirmClass:'btn-confirm-danger',
    onConfirm:async()=>{try{await api.deleteMemo(id);showToast('Memo berhasil dihapus.','success');await loadMemos();}catch(e){showToast(e.message,'error');}}});
}

// ═══ STAFF MANAGEMENT ═══
async function loadStaffPage(){
  if(!isAdmin()){navigate('home');return;}
  try{const users=await api.getUsers();renderStaffTable(users);}
  catch(e){showToast(e.message,'error');}
}
function renderStaffTable(users){
  const currentUser=getUser(),tbody=document.getElementById('staff-tbody');
  tbody.innerHTML='';
  if(!users||!users.length){tbody.innerHTML='<tr><td colspan="6" style="text-align:center;padding:32px;color:#bbb;">Belum ada data staff.</td></tr>';return;}
  users.forEach(u=>{
    const isSelf=u.id===currentUser.id;
    const avHtml=u.avatar_photo
      ?`<img src="/uploads/${u.avatar_photo}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0;" />`
      :`<div class="user-card-avatar" style="background:${u.avatar_color||'#334155'};width:36px;height:36px;font-size:14px;flex-shrink:0;">${u.name.charAt(0).toUpperCase()}</div>`;
    const roleTag=u.role==='admin'?`<span class="role-badge role-admin">Admin</span>`:`<span class="role-badge role-member">Member</span>`;
    tbody.innerHTML+=`<tr class="staff-row">
      <td><div style="display:flex;align-items:center;gap:10px;">${avHtml}<div>
        <div style="font-size:14px;font-weight:600;">${escapeHtml(u.name)}</div>
        <div style="font-size:11px;color:#bbb;">${isSelf?'(Anda)':''}</div>
      </div></div></td>
      <td style="font-size:13px;color:#555;">${escapeHtml(u.email)}</td>
      <td>${roleTag}</td>
      <td style="font-size:13px;color:#555;text-align:center;">${u.done_tasks||0} / ${u.total_tasks||0}</td>
      <td style="font-size:12px;color:#bbb;">${formatDateTime(u.created_at)}</td>
      <td><div style="display:flex;gap:6px;">
        <button class="btn-staff-edit" data-id="${u.id}" onclick="openEditStaff(this.dataset.id)">✏️ Edit</button>
        ${!isSelf?`<button class="btn-staff-delete" data-id="${u.id}" data-name="${escapeHtml(u.name)}" onclick="confirmDeleteStaff(this.dataset.id,this.dataset.name)">🗑️ Hapus</button>`:''}
      </div></td>
    </tr>`;
  });
}

// Avatar preview for staff modal
function previewAvatar(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const prev = document.getElementById('staff-avatar-preview');
    prev.innerHTML = `<img src="${e.target.result}" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:3px solid var(--btn-blue);" />`;
  };
  reader.readAsDataURL(file);
}

function openAddStaff(){
  editingUserId=null;
  document.getElementById('staff-modal-title').textContent='Tambah Akun Staff Baru';
  ['staff-modal-name','staff-modal-email','staff-modal-password'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('staff-modal-role').value='member';
  document.getElementById('staff-modal-color').value='#1D63ED';
  document.getElementById('staff-modal-avatar-input').value='';
  document.getElementById('staff-avatar-preview').innerHTML=`<div style="width:72px;height:72px;border-radius:50%;background:#e5e7eb;display:flex;align-items:center;justify-content:center;font-size:28px;">👤</div>`;
  document.getElementById('staff-modal-overlay').classList.add('open');
  setTimeout(()=>document.getElementById('staff-modal-name').focus(),50);
}
async function openEditStaff(id){
  try{
    const users=await api.getUsers();
    const u=users.find(x=>x.id==id);
    if(!u) return;
    editingUserId=id;
    document.getElementById('staff-modal-title').textContent='Edit Data Staff';
    document.getElementById('staff-modal-name').value=u.name;
    document.getElementById('staff-modal-email').value=u.email;
    document.getElementById('staff-modal-password').value='';
    document.getElementById('staff-modal-role').value=u.role;
    document.getElementById('staff-modal-color').value=u.avatar_color||'#1D63ED';
    document.getElementById('staff-modal-avatar-input').value='';
    const prev=document.getElementById('staff-avatar-preview');
    if(u.avatar_photo){
      prev.innerHTML=`<img src="/uploads/${u.avatar_photo}" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:3px solid var(--btn-blue);" />`;
    } else {
      prev.innerHTML=`<div style="width:72px;height:72px;border-radius:50%;background:${u.avatar_color||'#334155'};display:flex;align-items:center;justify-content:center;font-size:28px;color:#fff;font-weight:700;">${u.name.charAt(0).toUpperCase()}</div>`;
    }
    document.getElementById('staff-modal-overlay').classList.add('open');
  }catch(e){showToast(e.message,'error');}
}
function closeStaffModal(){document.getElementById('staff-modal-overlay').classList.remove('open');editingUserId=null;}
function handleStaffOverlayClick(e){if(e.target===e.currentTarget)closeStaffModal();}
async function saveStaff(){
  const name=document.getElementById('staff-modal-name').value.trim();
  const email=document.getElementById('staff-modal-email').value.trim();
  const password=document.getElementById('staff-modal-password').value;
  const role=document.getElementById('staff-modal-role').value;
  const avatar_color=document.getElementById('staff-modal-color').value;
  const avatarFile=document.getElementById('staff-modal-avatar-input').files[0];
  if(!name){showToast('Nama wajib diisi.','error');return;}
  if(!email){showToast('Email wajib diisi.','error');return;}
  if(!editingUserId&&!password){showToast('Password wajib diisi.','error');return;}
  const fd=new FormData();
  fd.append('name',name);fd.append('email',email);fd.append('role',role);fd.append('avatar_color',avatar_color);
  if(password) fd.append('password',password);
  if(avatarFile) fd.append('avatar',avatarFile);
  try{
    if(editingUserId){await api.updateUser(editingUserId,fd);showToast('Data staff diperbarui.','success');}
    else{await api.createUser(fd);showToast(`Akun ${name} berhasil dibuat.`,'success');}
    closeStaffModal();await loadStaffPage();
  }catch(e){showToast(e.message,'error');}
}
function confirmDeleteStaff(id,name){
  showConfirm({title:'Hapus Akun Staff',message:`Hapus akun <strong>"${escapeHtml(name)}"</strong>?<br><ul style="margin:10px 0 0 16px;font-size:12px;color:#666;line-height:1.8;"><li>Task yang dimiliki akan dilepas dari assignee</li><li>Laporan harian dan memo akan dihapus</li><li>Aksi ini tidak dapat dibatalkan</li></ul>`,
    confirmText:'Ya, Hapus Akun',confirmClass:'btn-confirm-danger',
    onConfirm:async()=>{try{await api.deleteUser(id);showToast(`Akun "${name}" berhasil dihapus.`,'success');await loadStaffPage();}catch(e){showToast(e.message,'error');}}});
}

// ═══ UTILS ═══
function escapeHtml(str){const d=document.createElement('div');d.textContent=String(str||'');return d.innerHTML;}
function formatDate(s){if(!s)return'-';const d=new Date(s);const m=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];return `${m[d.getMonth()]} ${String(d.getDate()).padStart(2,'0')}`;}
function formatDateTime(s){if(!s)return'-';const d=new Date(s);const m=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];return `${String(d.getDate()).padStart(2,'0')} ${m[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
function isDuePast(s){return s?new Date(s)<new Date():false;}
function formatSize(bytes){if(bytes<1024)return bytes+'B';if(bytes<1024*1024)return(bytes/1024).toFixed(1)+'KB';return(bytes/(1024*1024)).toFixed(1)+'MB';}
function getFileIcon(mimeType){if(!mimeType)return'📄';if(mimeType.startsWith('image/'))return'🖼️';if(mimeType==='application/pdf')return'📕';if(mimeType.includes('word'))return'📝';if(mimeType.includes('excel')||mimeType.includes('sheet'))return'📊';if(mimeType.includes('powerpoint')||mimeType.includes('presentation'))return'📊';return'📄';}
function buildAttachmentChip(att,showDelete=false){return `<div class="att-chip">${getFileIcon(att.mime_type)}<a href="/uploads/${att.filename}" target="_blank" style="color:inherit;text-decoration:none;">${escapeHtml(att.original_name)}</a><span class="att-size">${formatSize(att.size)}</span>${showDelete?`<button onclick="deleteAttachment(${att.id})" class="att-del" title="Hapus">✕</button>`:''}</div>`;}
async function deleteAttachment(id){
  showConfirm({title:'Hapus Lampiran',message:'Hapus lampiran ini?',confirmText:'Ya, Hapus',confirmClass:'btn-confirm-danger',
    onConfirm:async()=>{try{await api.deleteAttachment(id);showToast('Lampiran dihapus.','success');await loadTaskPage();}catch(e){showToast(e.message,'error');}}});
}
function showToast(msg,type='info'){const ex=document.getElementById('toast');if(ex)ex.remove();const t=document.createElement('div');t.id='toast';t.className=`toast toast-${type}`;t.textContent=msg;document.body.appendChild(t);setTimeout(()=>t.classList.add('show'),10);setTimeout(()=>{t.classList.remove('show');setTimeout(()=>t.remove(),300);},3500);}