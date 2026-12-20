/* attendance.js — күнделікті қатысу: серверден алу, белгілеу, сақтау және статистика */

const STATUS_LABELS = { present: 'Келді', absent: 'Келмеді', late: 'Кешікті' };
let me = null;
let currentRows = [];

/** Таңдалған күн мен топ бойынша қатысуды серверден алу және көрсету */
async function loadAttendance() {
  const date = document.getElementById('attDate').value;
  const group = document.getElementById('attGroup').value;
  if (!date) return;
  const params = new URLSearchParams({ date });
  if (group && me.role !== 'student') params.set('group', group);
  const data = await apiGet(`/api/attendance?${params.toString()}`);
  currentRows = data.rows;
  renderAttendance();
}

/** Кестені және статистиканы салу */
function renderAttendance() {
  const canEdit = me.role !== 'student';
  document.getElementById('attBody').innerHTML = currentRows.length ? currentRows.map(r => {
    const select = canEdit
      ? `<select class="status-select att-status" data-id="${r.student_id}">
          ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${v}</option>`).join('')}
         </select>`
      : `<span class="status-${r.status}">${STATUS_LABELS[r.status]}</span>`;
    return `<tr><td data-label="Студент">${escapeHtml(r.name)} <span class="muted">${escapeHtml(r.group_name)}</span></td>
      <td data-label="Күйі">${select}</td></tr>`;
  }).join('') : '<tr><td colspan="2"><div class="empty-state">Студенттер табылмады</div></td></tr>';

  const count = status => currentRows.filter(r => r.status === status).length;
  const total = currentRows.length || 1;
  const percent = Math.round((count('present') / total) * 100);
  document.getElementById('attStats').innerHTML = `
    <div class="card fade-up"><div class="muted">Келді</div><div class="stat-value">${count('present')}</div>
      <div class="progress"><div class="progress-bar" style="width:${percent}%"></div></div></div>
    <div class="card fade-up"><div class="muted">Кешікті</div><div class="stat-value">${count('late')}</div></div>
    <div class="card fade-up"><div class="muted">Келмеді</div><div class="stat-value">${count('absent')}</div></div>`;
}

/** Таңдалған мәндерді серверге бір сұраумен сақтау */
async function saveAttendance() {
  const date = document.getElementById('attDate').value;
  if (!date) { showToast('Күнді таңдаңыз', 'error'); return; }
  const records = Array.from(document.querySelectorAll('.att-status')).map(sel => ({
    student_id: Number(sel.dataset.id),
    status: sel.value,
  }));
  try {
    await apiPut('/api/attendance', { date, records });
    showToast('Қатысу сақталды', 'success');
    await loadAttendance();
  } catch (err) {
    notifyError(err);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  me = await requireAuth();
  if (!me) return;
  document.getElementById('attDate').value = todayISO();

  try {
    const groups = await apiGet('/api/groups');
    document.getElementById('attGroup').innerHTML = '<option value="">Барлық топтар</option>' +
      groups.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
    if (me.role === 'student') {
      document.getElementById('attGroup').style.display = 'none';
    }
    if (me.role === 'student') {
      document.getElementById('saveAttendance').style.display = 'none';
    }
    await loadAttendance();
  } catch (err) {
    notifyError(err);
  }

  document.getElementById('attDate').addEventListener('change', loadAttendance);
  document.getElementById('attGroup').addEventListener('change', loadAttendance);
  document.getElementById('saveAttendance').addEventListener('click', saveAttendance);
});
