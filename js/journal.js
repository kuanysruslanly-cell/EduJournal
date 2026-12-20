/* journal.js — электрондық журнал: Excel сияқты кесте. Ұяшықтар тікелей өңделеді, әр өзгеріс серверге сақталады. */

let me = null;
let state = { subject: null, group: '', lessons: 0, hours: 0, columns: [], rows: [] };

/** Бағаны тексеру: бос (өшіру), НБ немесе 0–100 сан */
function normalizeGrade(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (v === '') return { ok: true, value: '' };
  if (v.toUpperCase() === 'НБ' || v.toLowerCase() === 'нб') return { ok: true, value: 'НБ' };
  const n = Number(v.replace(',', '.'));
  if (Number.isFinite(n) && n >= 0 && n <= 100) return { ok: true, value: String(n) };
  return { ok: false };
}

/** Жол бойынша жалпы балл мен соңғы бағаны есептеу */
function recalcRow(row) {
  const total = Object.values(row.cells).reduce((sum, v) => (v === 'НБ' || v === '' ? sum : sum + Number(v)), 0);
  row.total = Math.round(total * 100) / 100;
  row.final = state.hours > 0 ? Math.round((total / state.hours) * 100) / 100 : null;
}

/** Бағандардың тақырыбы: күн және жою батырмасы */
function headHtml() {
  const dates = state.columns.map(c => `
    <th class="num-col" style="min-width:86px">
      <div class="date-head">
        <span>${formatDate(c.date)}</span>
        <button class="date-del" title="Күнді өшіру" onclick="deleteColumn(${c.id})">✖</button>
      </div>
    </th>`).join('');
  return `<tr>
    <th class="num-col">№</th>
    <th class="sticky-col">Студент</th>
    ${dates}
    <th class="total-cell">Жалпы балл</th>
    <th class="final-cell">Баға</th>
  </tr>`;
}

/** Студент жолдарын салу (іздеу сүзгісімен) */
function bodyHtml() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const rows = state.rows.filter(r => !q || r.name.toLowerCase().includes(q));
  if (!rows.length) {
    return `<tr><td colspan="${state.columns.length + 4}"><div class="empty-state">Студенттер табылмады</div></td></tr>`;
  }
  return rows.map((r, i) => `
    <tr data-student="${r.student_id}">
      <td class="num-col">${i + 1}</td>
      <td class="sticky-col">${escapeHtml(r.name)}</td>
      ${state.columns.map(c => `
        <td><input class="cell-input" data-col="${c.id}" data-student="${r.student_id}"
             value="${escapeHtml(r.cells[c.id] ?? '')}" autocomplete="off"></td>`).join('')}
      <td class="total-cell" data-total="${r.student_id}">${r.total}</td>
      <td class="final-cell" data-final="${r.student_id}">${r.final == null ? '—' : r.final}</td>
    </tr>`).join('');
}

/** Кестені толық қайта салу */
function renderSheet() {
  const hasData = state.subject && state.group;
  document.getElementById('emptyMsg').style.display = hasData ? 'none' : 'block';
  document.getElementById('sheet').style.display = hasData ? 'table' : 'none';
  if (!hasData) return;
  document.getElementById('sheetHead').innerHTML = headHtml();
  document.getElementById('sheetBody').innerHTML = bodyHtml();
  document.getElementById('lessonsCount').value = state.lessons;
  document.getElementById('hoursCount').value = state.hours;
  bindCells();
}

/** Ұяшықтар үшін оқиғалар: өзгерту, Enter арқылы төмен өту */
function bindCells() {
  document.querySelectorAll('.cell-input').forEach(input => {
    input.addEventListener('change', () => saveCell(input));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const below = input.closest('tr').nextElementSibling;
        const target = below && below.querySelector(`.cell-input[data-col="${input.dataset.col}"]`);
        if (target) target.focus();
      }
    });
  });
}

/** Бір ұяшықты серверге сақтау */
async function saveCell(input) {
  const check = normalizeGrade(input.value);
  if (!check.ok) {
    input.classList.add('bad');
    showToast('Баға 0–100 аралығында немесе НБ болуы керек', 'error');
    return;
  }
  input.classList.remove('bad');
  const studentId = Number(input.dataset.student);
  const colId = Number(input.dataset.col);
  try {
    await apiPut('/api/grades', { student_id: studentId, column_id: colId, value: check.value });
    input.value = check.value;
    const row = state.rows.find(r => r.student_id === studentId);
    if (check.value === '') delete row.cells[colId]; else row.cells[colId] = check.value;
    recalcRow(row);
    refreshTotals(row);
  } catch (err) {
    input.classList.add('bad');
    notifyError(err);
  }
}

/** Жол соңындағы жалпы балл мен бағаны жаңарту (кестені қайта салмай) */
function refreshTotals(row) {
  document.querySelector(`[data-total="${row.student_id}"]`).textContent = row.total;
  document.querySelector(`[data-final="${row.student_id}"]`).textContent = row.final == null ? '—' : row.final;
}

/** Барлық жолдардың есебін қайта шығару (сағат өзгергенде) */
function refreshAllTotals() {
  state.rows.forEach(r => { recalcRow(r); refreshTotals(r); });
}

/** Таңдалған пән мен топ бойынша журналды серверден жүктеу */
async function loadJournal() {
  const subjectId = document.getElementById('subjectSelect').value;
  const group = document.getElementById('groupSelect').value;
  if (!subjectId || !group) {
    state = { subject: null, group: '', lessons: 0, hours: 0, columns: [], rows: [] };
    renderSheet();
    return;
  }
  const data = await apiGet(`/api/journal?subject_id=${subjectId}&group=${encodeURIComponent(group)}`);
  state = {
    subject: data.subject, group: data.group, lessons: data.lessons, hours: data.hours,
    columns: data.columns, rows: data.rows,
  };
  state.rows.forEach(recalcRow);
  renderSheet();
}

/** Сабақтар мен сағаттар санын сақтау */
async function saveMeta() {
  if (!state.subject) return;
  const lessons = Number(document.getElementById('lessonsCount').value || 0);
  const hours = Number(document.getElementById('hoursCount').value || 0);
  try {
    await apiPut('/api/journal/meta', {
      subject_id: state.subject.id, group_name: state.group, lessons, hours,
    });
    state.lessons = lessons;
    state.hours = hours;
    refreshAllTotals();
    showToast('Сақталды', 'success');
  } catch (err) {
    notifyError(err);
  }
}

/** Жаңа күн (баған) қосу */
async function addDate() {
  if (!state.subject) { showToast('Алдымен пәнді және топты таңдаңыз', 'error'); return; }
  const date = document.getElementById('newDate').value;
  if (!date) { showToast('Күнді таңдаңыз', 'error'); return; }
  try {
    await apiPost('/api/journal/columns', {
      subject_id: state.subject.id, group_name: state.group, date,
    });
    await loadJournal();
    showToast('Күн қосылды', 'success');
  } catch (err) {
    notifyError(err);
  }
}

/** Күнді (бағанды) өшіру (global, onclick үшін) */
async function deleteColumn(id) {
  if (!confirm('Бұл күннің барлық бағасы өшеді. Жалғастыру керек пе?')) return;
  try {
    await apiDelete(`/api/journal/columns/${id}`);
    await loadJournal();
    showToast('Күн өшірілді', 'info');
  } catch (err) {
    notifyError(err);
  }
}

/** Пән мен топ тізімін толтыру */
async function fillSelectors() {
  const [subjects, groups] = await Promise.all([apiGet('/api/subjects'), apiGet('/api/groups')]);
  const subjSel = document.getElementById('subjectSelect');
  const groupSel = document.getElementById('groupSelect');
  subjSel.innerHTML = '<option value="">Пәнді таңдаңыз</option>' +
    subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  groupSel.innerHTML = '<option value="">Топты таңдаңыз</option>' +
    groups.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
}

document.addEventListener('DOMContentLoaded', async () => {
  me = await requireAuth(['admin', 'teacher']);
  if (!me) return;
  document.getElementById('newDate').value = todayISO();
  try {
    await fillSelectors();
  } catch (err) {
    notifyError(err);
  }
  document.getElementById('subjectSelect').addEventListener('change', () => loadJournal().catch(notifyError));
  document.getElementById('groupSelect').addEventListener('change', () => loadJournal().catch(notifyError));
  document.getElementById('searchInput').addEventListener('input', renderSheet);
  document.getElementById('saveMeta').addEventListener('click', saveMeta);
  document.getElementById('addDate').addEventListener('click', addDate);
  renderSheet();
});
