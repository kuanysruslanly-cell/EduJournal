/* students.js — студенттер: серверден іздеу/сүзу, қосу, өзгерту, өшіру (әкімші) және профиль */

let me = null;
let editingStudentId = null;
let deletingStudentId = null;

/** Студенттер кестесін сервердегі сүзгі параметрлерімен жүктеу */
async function renderStudents() {
  const q = document.getElementById('searchInput').value.trim();
  const group = document.getElementById('groupFilter').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (group) params.set('group', group);
  const list = await apiGet(`/api/students?${params.toString()}`);
  const isAdmin = true; // мұғалімдер де студенттерді басқара алады

  document.getElementById('studentsBody').innerHTML = list.length ? list.map(s => `
    <tr>
      <td data-label="Аты-жөні"><strong>${escapeHtml(s.name)}</strong></td>
      <td data-label="Топ"><span class="badge badge-info">${escapeHtml(s.group_name)}</span></td>
      <td data-label="Телефон">${escapeHtml(s.phone)}</td>
      <td data-label="Email">${escapeHtml(s.email)}</td>
      <td data-label="Әрекет">
        <button class="btn btn-outline btn-small" onclick="showStudentProfile(${s.id})">👁️</button>
        ${isAdmin ? `
        <button class="btn btn-outline btn-small" onclick="openEditStudent(${s.id})">✏️</button>
        <button class="btn btn-danger btn-small" onclick="askDeleteStudent(${s.id})">🗑️</button>` : ''}
      </td>
    </tr>`).join('') : `<tr><td colspan="5"><div class="empty-state">Студенттер табылмады</div></td></tr>`;
}

/** Студенттің профиль картасын серверден алып көрсету (global) */
async function showStudentProfile(id) {
  try {
    const s = await apiGet(`/api/students/${id}`);
    const card = document.getElementById('profileCard');
    card.style.display = 'block';
    card.classList.add('fade-up');
    card.innerHTML = `
      <div class="profile-header">
        <div class="profile-avatar">${escapeHtml(s.name.charAt(0))}</div>
        <div><div class="page-title" style="font-size:20px">${escapeHtml(s.name)}</div>
        <div class="muted">${escapeHtml(s.group_name)} тобы</div></div>
      </div>
      <div class="section">
        <div class="info-row"><span class="info-label">Телефон</span><span class="info-value">${escapeHtml(s.phone)}</span></div>
        <div class="info-row"><span class="info-label">Email</span><span class="info-value">${escapeHtml(s.email)}</span></div>
        <div class="info-row"><span class="info-label">Орташа баға</span><span class="info-value">${s.avg}</span></div>
        <div class="info-row"><span class="info-label">Бағалар саны</span><span class="info-value">${s.grade_count}</span></div>
      </div>`;
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    notifyError(err);
  }
}

/** Қосу немесе өңдеу модалін ашу */
function openStudentModal(student) {
  editingStudentId = student ? student.id : null;
  document.getElementById('studentModalTitle').textContent = student ? 'Студентті өзгерту' : 'Студент қосу';
  document.getElementById('sName').value = student ? student.name : '';
  document.getElementById('sGroup').value = student ? student.group_name : '';
  document.getElementById('sPhone').value = student ? student.phone : '';
  document.getElementById('sEmail').value = student ? student.email : '';
  ['sNameErr', 'sGroupErr', 'sPhoneErr', 'sEmailErr'].forEach(id => document.getElementById(id).textContent = '');
  openModal('studentModal');
}

/** Өңдеу (global) */
async function openEditStudent(id) {
  const s = await apiGet(`/api/students/${id}`);
  openStudentModal(s);
}

/** Өшіру растауы (global) */
function askDeleteStudent(id) {
  deletingStudentId = id;
  openModal('deleteModal');
}

/** Студент формасын тексеріп серверге жіберу */
async function saveStudent(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('sName').value.trim(),
    group_name: document.getElementById('sGroup').value,
    phone: document.getElementById('sPhone').value.trim(),
    email: document.getElementById('sEmail').value.trim(),
  };
  const errs = { sNameErr: '', sGroupErr: '', sPhoneErr: '', sEmailErr: '' };
  if (payload.name.length < 5 || !payload.name.includes(' ')) errs.sNameErr = 'Толық аты-жөнін енгізіңіз (кемінде екі сөз)';
  if (!payload.group_name) errs.sGroupErr = 'Топты таңдаңыз';
  if (!/^\+?[0-9\s()-]{10,20}$/.test(payload.phone)) errs.sPhoneErr = 'Телефон нөмірі дұрыс емес';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) errs.sEmailErr = 'Email дұрыс емес';
  Object.entries(errs).forEach(([id, msg]) => document.getElementById(id).textContent = msg);
  if (Object.values(errs).some(Boolean)) return;

  try {
    if (editingStudentId) {
      await apiPut(`/api/students/${editingStudentId}`, payload);
      showToast('Студент жаңартылды', 'success');
    } else {
      await apiPost('/api/students', payload);
      showToast('Студент қосылды', 'success');
    }
    closeModal('studentModal');
    await renderStudents();
  } catch (err) {
    notifyError(err);
  }
}

/** Студентті серверден өшіру (бағалары мен қатысуы да өшеді) */
async function confirmDeleteStudent() {
  try {
    await apiDelete(`/api/students/${deletingStudentId}`);
    closeModal('deleteModal');
    document.getElementById('profileCard').style.display = 'none';
    showToast('Студент өшірілді', 'info');
    await renderStudents();
  } catch (err) {
    notifyError(err);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  me = await requireAuth(['admin', 'teacher']);
  if (!me) return;
  const isAdmin = true; // мұғалімдер де студенттерді басқара алады

  try {
    const groups = await apiGet('/api/groups');
    const opts = groups.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
    document.getElementById('groupFilter').innerHTML = '<option value="">Барлық топтар</option>' + opts;
    document.getElementById('sGroup').innerHTML = opts;
    await renderStudents();
  } catch (err) {
    notifyError(err);
  }

  if (!isAdmin) {
    document.getElementById('addStudentBtn').style.display = 'none';
  }
  document.getElementById('searchInput').addEventListener('input', renderStudents);
  document.getElementById('groupFilter').addEventListener('change', renderStudents);
  document.getElementById('addStudentBtn').addEventListener('click', () => openStudentModal(null));
  document.getElementById('studentForm').addEventListener('submit', saveStudent);
  document.getElementById('cancelStudent').addEventListener('click', () => closeModal('studentModal'));
  document.getElementById('cancelDelete').addEventListener('click', () => closeModal('deleteModal'));
  document.getElementById('confirmDelete').addEventListener('click', confirmDeleteStudent);
});
