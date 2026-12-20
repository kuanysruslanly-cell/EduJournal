/* schedule.js — сабақ кестесі: оқытушы өз сабақтарын қосады/өшіреді; әкімші барлық оқытушыларды таңдай алады */

const WEEK_DAYS = ['Дүйсенбі', 'Сейсенбі', 'Сәрсенбі', 'Бейсенбі', 'Жұма', 'Сенбі'];
let me = null;
let deletingLessonId = null;

/** Кестені салу. Әкімші таңдаған оқытушыны көрсетеді, оқытушы — өзінікін. */
async function renderTimetable() {
  const teacherId = document.getElementById('teacherFilter').value;
  const params = (me.role === 'admin' && teacherId) ? `?teacher_id=${teacherId}` : '';
  const lessons = await apiGet(`/api/schedule${params}`);

  document.getElementById('timetable').innerHTML = WEEK_DAYS.map((day, idx) => {
    const items = lessons
      .filter(l => l.day === day)
      .map(l => {
        const canDelete = me.role === 'admin' || l.teacher_id === me.teacher_id;
        return `
        <div class="lesson-card">
          <div class="lesson-time">${escapeHtml(l.start_time)} – ${escapeHtml(l.end_time)}</div>
          <div class="lesson-name">${escapeHtml(l.subject_name)}</div>
          <div class="lesson-meta">${escapeHtml(l.group_name)} тобы · 🏫 ${escapeHtml(l.room || '—')}</div>
          ${me.role === 'admin' ? `<div class="lesson-meta">👩‍🏫 ${escapeHtml(l.teacher_name)}</div>` : ''}
          ${canDelete ? `<button class="btn btn-danger btn-small" style="margin-top:6px" onclick="askDeleteLesson(${l.id})">🗑️ Өшіру</button>` : ''}
        </div>`;
      }).join('');
    return `<div class="day-col fade-up">
      <div class="day-title">${WEEK_DAYS[idx]}</div>
      ${items || '<div class="muted">Сабақ жоқ</div>'}
    </div>`;
  }).join('');
}

/** Сабақ қосу модалін ашу */
function openLessonModal() {
  ['lSubjectErr', 'lGroupErr', 'lStartErr', 'lEndErr'].forEach(id => document.getElementById(id).textContent = '');
  document.getElementById('lStart').value = '';
  document.getElementById('lEnd').value = '';
  document.getElementById('lRoom').value = '';
  openModal('lessonModal');
}

/** Сабақты серверге сақтау */
async function saveLesson(e) {
  e.preventDefault();
  ['lSubjectErr', 'lGroupErr', 'lStartErr', 'lEndErr'].forEach(id => document.getElementById(id).textContent = '');
  const payload = {
    subject_id: Number(document.getElementById('lSubject').value),
    group_name: document.getElementById('lGroup').value,
    day_of_week: Number(document.getElementById('lDay').value),
    start_time: document.getElementById('lStart').value,
    end_time: document.getElementById('lEnd').value,
    room: document.getElementById('lRoom').value.trim(),
  };
  let ok = true;
  if (!payload.subject_id) { document.getElementById('lSubjectErr').textContent = 'Пәнді таңдаңыз'; ok = false; }
  if (!payload.group_name) { document.getElementById('lGroupErr').textContent = 'Топты таңдаңыз'; ok = false; }
  if (!payload.start_time) { document.getElementById('lStartErr').textContent = 'Бастау уақытын көрсетіңіз'; ok = false; }
  if (!payload.end_time) { document.getElementById('lEndErr').textContent = 'Аяқталу уақытын көрсетіңіз'; ok = false; }
  if (!ok) return;
  try {
    await apiPost('/api/schedule', payload);
    closeModal('lessonModal');
    showToast('Сабақ қосылды', 'success');
    await renderTimetable();
  } catch (err) {
    notifyError(err);
  }
}

/** Өшіру растауы (global) */
function askDeleteLesson(id) {
  deletingLessonId = id;
  openModal('deleteModal');
}

/** Сабақты өшіру */
async function confirmDeleteLesson() {
  try {
    await apiDelete(`/api/schedule/${deletingLessonId}`);
    closeModal('deleteModal');
    showToast('Сабақ өшірілді', 'info');
    await renderTimetable();
  } catch (err) {
    notifyError(err);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  me = await requireAuth(['admin', 'teacher']);
  if (!me) return;
  try {
    const [subjects, groups] = await Promise.all([apiGet('/api/subjects'), apiGet('/api/groups')]);
    document.getElementById('lSubject').innerHTML = '<option value="">Пәнді таңдаңыз</option>' +
      subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
    document.getElementById('lGroup').innerHTML = '<option value="">Топты таңдаңыз</option>' +
      groups.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');

    if (me.role === 'admin') {
      // Әкімші үшін оқытушы таңдау: барлық оқытушылардың кестесі
      document.getElementById('scheduleSubtitle').textContent = 'Барлық оқытушылардың сабақ кестесі';
      const teachers = await apiGet('/api/teachers');
      const sel = document.getElementById('teacherFilter');
      sel.style.display = '';
      sel.innerHTML = '<option value="">Барлық оқытушылар</option>' +
        teachers.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      sel.addEventListener('change', () => renderTimetable().catch(notifyError));
    }
    await renderTimetable();
  } catch (err) {
    notifyError(err);
  }

  document.getElementById('addLessonBtn').addEventListener('click', openLessonModal);
  document.getElementById('lessonForm').addEventListener('submit', saveLesson);
  document.getElementById('cancelLesson').addEventListener('click', () => closeModal('lessonModal'));
  document.getElementById('cancelDelete').addEventListener('click', () => closeModal('deleteModal'));
  document.getElementById('confirmDelete').addEventListener('click', confirmDeleteLesson);
});
