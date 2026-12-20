/* extra.js — оқытушылар, пәндер, есептер, профиль, баптаулар және әрекет журналы беттері */

/* ================= ОҚЫТУШЫЛАР ================= */
let teacherMe = null;
let editingTeacherId = null;
let deletingTeacherId = null;

/** Оқытушылар тізімі. Жеке деректер (телефон, email) тек әкімшіге көрінеді (сервер де солай жібереді). */
async function renderTeachers() {
  const q = document.getElementById('searchInput').value.trim();
  const list = await apiGet(`/api/teachers?q=${encodeURIComponent(q)}`);
  const isAdmin = teacherMe.role === 'admin';
  const colCount = isAdmin ? 5 : 2;
  document.getElementById('teachersBody').innerHTML = list.length ? list.map(t => {
    if (!isAdmin) {
      return `<tr>
        <td data-label="Аты-жөні"><strong>${escapeHtml(t.name)}</strong></td>
        <td data-label="Пәні"><span class="badge badge-info">${escapeHtml(t.subject)}</span></td>
      </tr>`;
    }
    return `<tr>
      <td data-label="Аты-жөні"><strong>${escapeHtml(t.name)}</strong></td>
      <td data-label="Пәні"><span class="badge badge-info">${escapeHtml(t.subject)}</span></td>
      <td data-label="Телефон">${escapeHtml(t.phone)}</td>
      <td data-label="Email">${escapeHtml(t.email)}</td>
      <td data-label="Әрекет">
        <button class="btn btn-outline btn-small" onclick="openEditTeacher(${t.id})">✏️</button>
        <button class="btn btn-danger btn-small" onclick="askDeleteTeacher(${t.id}, '${escapeHtml(t.name)}')">🗑️</button>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="${colCount}"><div class="empty-state">Оқытушылар табылмады</div></td></tr>`;
  document.querySelector('#teachersTable thead').innerHTML = isAdmin
    ? '<tr><th>Аты-жөні</th><th>Пәні</th><th>Телефон</th><th>Email</th><th>Әрекет</th></tr>'
    : '<tr><th>Аты-жөні</th><th>Пәні</th></tr>';
}

/** Өңдеу модалі (тек әкімші) */
async function openEditTeacher(id) {
  const list = await apiGet('/api/teachers');
  const t = list.find(x => x.id === id);
  if (!t) return;
  editingTeacherId = id;
  document.getElementById('teacherModalTitle').textContent = 'Оқытушы деректерін өзгерту';
  document.getElementById('tName').value = t.name;
  document.getElementById('tSubject').value = t.subject;
  document.getElementById('tPhone').value = t.phone;
  document.getElementById('tEmail').value = t.email;
  ['tNameErr', 'tSubjectErr', 'tPhoneErr', 'tEmailErr'].forEach(x => document.getElementById(x).textContent = '');
  openModal('teacherModal');
}

/** Өшіру растауы (global) */
function askDeleteTeacher(id, name) {
  deletingTeacherId = id;
  document.getElementById('deleteTitle').textContent = `«${name}» аккаунтын өшіру керек пе?`;
  openModal('deleteModal');
}

/** Әкімші оқытушы деректерін сақтайды */
async function saveTeacher(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('tName').value.trim(),
    subject: document.getElementById('tSubject').value.trim(),
    phone: document.getElementById('tPhone').value.trim(),
    email: document.getElementById('tEmail').value.trim(),
  };
  const errs = { tNameErr: '', tSubjectErr: '', tPhoneErr: '', tEmailErr: '' };
  if (payload.name.length < 5) errs.tNameErr = 'Аты-жөнін толық енгізіңіз';
  if (!payload.subject) errs.tSubjectErr = 'Пәнді көрсетіңіз';
  if (!/^\+?[0-9\s()-]{10,20}$/.test(payload.phone)) errs.tPhoneErr = 'Телефон дұрыс емес';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) errs.tEmailErr = 'Email дұрыс емес';
  Object.entries(errs).forEach(([id, msg]) => document.getElementById(id).textContent = msg);
  if (Object.values(errs).some(Boolean)) return;
  try {
    await apiPut(`/api/teachers/${editingTeacherId}`, payload);
    closeModal('teacherModal');
    showToast('Деректер сақталды', 'success');
    await renderTeachers();
  } catch (err) {
    notifyError(err);
  }
}

/** Оқытушы аккаунтын өшіру (тек әкімші) */
async function confirmDeleteTeacher() {
  try {
    await apiDelete(`/api/teachers/${deletingTeacherId}`);
    closeModal('deleteModal');
    showToast('Аккаунт өшірілді', 'info');
    await renderTeachers();
  } catch (err) {
    notifyError(err);
  }
}

/** Оқытушылар беті */
async function initTeachersPage() {
  teacherMe = await requireAuth(['admin', 'teacher']);
  if (!teacherMe) return;
  // Оқытушыларды қосу тіркелу арқылы жүреді, сондықтан «Қосу» түймесі жоқ
  const addBtn = document.getElementById('addTeacherBtn');
  if (addBtn) addBtn.style.display = 'none';
  try {
    await renderTeachers();
  } catch (err) {
    notifyError(err);
  }
  document.getElementById('searchInput').addEventListener('input', () => renderTeachers().catch(notifyError));
  document.getElementById('teacherForm').addEventListener('submit', saveTeacher);
  document.getElementById('cancelTeacher').addEventListener('click', () => closeModal('teacherModal'));
  document.getElementById('cancelDelete').addEventListener('click', () => closeModal('deleteModal'));
  document.getElementById('confirmDelete').addEventListener('click', confirmDeleteTeacher);
}

/* ================= ПӘНДЕР ================= */
let subjectMe = null;

/** Пәндер және оларды беретін оқытушылар (жеке деректерсіз) */
async function renderSubjects() {
  const list = await apiGet('/api/subjects');
  document.getElementById('subjectsBody').innerHTML = list.length ? list.map(s => `
    <tr>
      <td data-label="Пән атауы"><strong>${escapeHtml(s.name)}</strong></td>
      <td data-label="Оқытушылар">${s.teachers.length
        ? s.teachers.map(t => `<span class="badge badge-info" style="margin:2px">${escapeHtml(t)}</span>`).join(' ')
        : '<span class="badge badge-warning">Әзірге оқытушы жоқ</span>'}</td>
    </tr>`).join('') : `<tr><td colspan="2"><div class="empty-state">Пәндер әлі жоқ</div></td></tr>`;
}

/** Жаңа пән қосу (оқытушы да, әкімші де) */
async function saveSubject(e) {
  e.preventDefault();
  const name = document.getElementById('subName').value.trim();
  document.getElementById('subNameErr').textContent = '';
  if (name.length < 2) { document.getElementById('subNameErr').textContent = 'Пән атауын енгізіңіз'; return; }
  try {
    await apiPost('/api/subjects', { name });
    closeModal('subjectModal');
    showToast('Пән қосылды', 'success');
    await renderSubjects();
  } catch (err) {
    document.getElementById('subNameErr').textContent = err.message;
  }
}

/** Пәндер беті */
async function initSubjectsPage() {
  subjectMe = await requireAuth(['admin', 'teacher']);
  if (!subjectMe) return;
  try {
    await renderSubjects();
  } catch (err) {
    notifyError(err);
  }
  document.getElementById('addSubjectBtn').addEventListener('click', () => {
    document.getElementById('subName').value = '';
    document.getElementById('subNameErr').textContent = '';
    openModal('subjectModal');
  });
  document.getElementById('subjectForm').addEventListener('submit', saveSubject);
  document.getElementById('cancelSubject').addEventListener('click', () => closeModal('subjectModal'));
}

/* ================= ЕСЕПТЕР ================= */

/** Студенттер бойынша есеп: орташа баға, қатысу, санат */
async function renderReports() {
  const data = await apiGet('/api/reports');
  document.getElementById('reportStats').innerHTML = `
    <div class="card stat-card fade-up"><div class="stat-icon">📈</div><div><div class="stat-value">${data.overall_avg}</div><div class="stat-label">Орташа үлгерім</div></div></div>
    <div class="card stat-card fade-up"><div class="stat-icon">✅</div><div><div class="stat-value">${data.overall_attendance}%</div><div class="stat-label">Орташа қатысу</div></div></div>
    <div class="card stat-card fade-up"><div class="stat-icon">🎓</div><div><div class="stat-value">${data.students}</div><div class="stat-label">Студенттер</div></div></div>`;

  document.getElementById('rankList').innerHTML = data.rows.map((r, i) => `
    <div class="list-item">
      <div><strong>${i + 1}. ${escapeHtml(r.name)}</strong><div class="muted">${escapeHtml(r.group_name)} · қатысу ${r.attendance}%</div></div>
      <span class="badge ${r.category === 'Жоғары' ? 'badge-success' : r.category === 'Орташа' ? 'badge-warning' : 'badge-danger'}">${r.avg}</span>
    </div>`).join('') || '<div class="empty-state">Деректер жоқ</div>';

  document.getElementById('categoryList').innerHTML = Object.entries(data.counts).map(([k, v]) => `
    <div class="list-item"><span>${k} үлгерім</span><span class="badge badge-info">${v} студент</span></div>`).join('');
}

/** Есептер беті. CSV сервер арқылы жүктеледі. */
async function initReportsPage() {
  const me = await requireAuth(['admin', 'teacher']);
  if (!me) return;
  try {
    await renderReports();
  } catch (err) {
    notifyError(err);
  }
  document.getElementById('exportGrades').addEventListener('click', () => {
    window.location.href = '/api/reports/export/grades';
  });
  document.getElementById('exportAttendance').addEventListener('click', () => {
    window.location.href = '/api/reports/export/attendance';
  });
}

/* ================= ПРОФИЛЬ ================= */
let profileMe = null;

/** Өз профилін көрсету */
function renderProfile(me) {
  document.getElementById('profileView').innerHTML = `
    <div class="profile-header">
      <div class="profile-avatar">${escapeHtml((me.name || '?').charAt(0))}</div>
      <div><div class="page-title" style="font-size:20px">${escapeHtml(me.name)}</div>
      <div class="muted">${escapeHtml(me.role_name)}</div></div>
    </div>
    <div class="section">
      <div class="info-row"><span class="info-label">Логин</span><span class="info-value">${escapeHtml(me.username)}</span></div>
      <div class="info-row"><span class="info-label">Пәні</span><span class="info-value">${escapeHtml(me.subject)}</span></div>
      <div class="info-row"><span class="info-label">Email</span><span class="info-value">${escapeHtml(me.email)}</span></div>
      <div class="info-row"><span class="info-label">Телефон</span><span class="info-value">${escapeHtml(me.phone)}</span></div>
    </div>`;
  document.getElementById('pName').value = me.name;
  document.getElementById('pSubject').value = me.subject;
  document.getElementById('pPhone').value = me.phone;
  document.getElementById('pEmail').value = me.email;
}

/** Профильді серверге сақтау */
async function saveProfile(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('pName').value.trim(),
    subject: document.getElementById('pSubject').value.trim(),
    phone: document.getElementById('pPhone').value.trim(),
    email: document.getElementById('pEmail').value.trim(),
  };
  const errs = { pNameErr: '', pSubjectErr: '', pPhoneErr: '', pEmailErr: '' };
  if (payload.name.length < 5 || !payload.name.includes(' ')) errs.pNameErr = 'Толық аты-жөніңізді енгізіңіз';
  if (!payload.subject) errs.pSubjectErr = 'Пәніңізді көрсетіңіз';
  if (!/^\+?[0-9\s()-]{10,20}$/.test(payload.phone)) errs.pPhoneErr = 'Телефон дұрыс емес';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) errs.pEmailErr = 'Email дұрыс емес';
  Object.entries(errs).forEach(([id, msg]) => document.getElementById(id).textContent = msg);
  if (Object.values(errs).some(Boolean)) return;
  try {
    profileMe = await apiPut('/api/me', payload);
    renderProfile(profileMe);
    showToast('Профиль сақталды', 'success');
  } catch (err) {
    notifyError(err);
  }
}

/** Профиль беті */
async function initProfilePage() {
  profileMe = await requireAuth(['admin', 'teacher']);
  if (!profileMe) return;
  renderProfile(profileMe);
  document.getElementById('profileForm').addEventListener('submit', saveProfile);
}

/* ================= БАПТАУЛАР ================= */

/** Құпиясөзді серверде өзгерту */
async function changePassword(e) {
  e.preventDefault();
  const oldPw = document.getElementById('oldPw').value;
  const newPw = document.getElementById('newPw').value;
  document.getElementById('oldPwErr').textContent = '';
  document.getElementById('newPwErr').textContent = '';
  if (newPw.length < 6) { document.getElementById('newPwErr').textContent = 'Жаңа құпиясөз кемінде 6 таңба'; return; }
  try {
    await apiPut('/api/me/password', { old_password: oldPw, new_password: newPw });
    document.getElementById('pwForm').reset();
    showToast('Құпиясөз өзгертілді', 'success');
  } catch (err) {
    document.getElementById('oldPwErr').textContent = err.message;
  }
}

/** Тақырып және анимация баптауын сақтау */
async function saveUISettings(patch) {
  try {
    const s = await apiPut('/api/me/settings', patch);
    applyUserSettings(s);
    showToast('Баптаулар сақталды', 'success');
  } catch (err) {
    notifyError(err);
  }
}

/** Баптаулар беті */
async function initSettingsPage() {
  const me = await requireAuth(['admin', 'teacher']);
  if (!me) return;
  applyUserSettings(me.settings);
  document.getElementById('darkToggle').checked = me.settings.theme === 'dark';
  document.getElementById('animToggle').checked = me.settings.anim === false;

  document.getElementById('pwForm').addEventListener('submit', changePassword);
  document.getElementById('darkToggle').addEventListener('change', (e) => {
    saveUISettings({ theme: e.target.checked ? 'dark' : 'light' });
  });
  document.getElementById('animToggle').addEventListener('change', (e) => {
    saveUISettings({ anim: !e.target.checked });
  });
  document.getElementById('logoutBtn2').addEventListener('click', logout);
}

/* ================= ӘРЕКЕТ ЖУРНАЛЫ (тек әкімші) ================= */

/** Барлық әрекеттер: кім, не істеді, қашан */
async function initActivityPage() {
  const me = await requireAuth(['admin']);
  if (!me) return;
  try {
    const rows = await apiGet('/api/activities');
    document.getElementById('activityBody').innerHTML = rows.length ? rows.map(r => `
      <tr>
        <td data-label="Уақыты">${escapeHtml(r.created_at)}</td>
        <td data-label="Кім"><strong>${escapeHtml(r.user_full_name || r.user_name || 'Жүйе')}</strong>
          <div class="muted">${escapeHtml(r.user_name || '')}</div></td>
        <td data-label="Не істеді">${escapeHtml(r.text)}</td>
      </tr>`).join('') : `<tr><td colspan="3"><div class="empty-state">Әрекеттер жоқ</div></td></tr>`;
  } catch (err) {
    notifyError(err);
  }
}
