/* dashboard.js — басты бет: статистика, топтар бойынша диаграмма, соңғы әрекеттер және менің сабақтарым */

/** Статистикалық карточкалар */
function renderStats(stats) {
  document.getElementById('statsGrid').innerHTML = stats.map((it, i) => `
    <div class="card stat-card fade-up" style="animation-delay:${i * 0.08}s">
      <div class="stat-icon">${it.icon}</div>
      <div><div class="stat-value">${escapeHtml(it.value)}</div><div class="stat-label">${escapeHtml(it.label)}</div></div>
    </div>`).join('');
}

/** Топтар бойынша орташа баға диаграммасы */
function renderChart(items) {
  document.getElementById('perfChart').innerHTML = items.length ? items.map(d => `
    <div class="bar-col">
      <div class="bar-value">${Math.round(d.value)}</div>
      <div class="bar" style="height:${Math.max(Math.round(d.value), 4)}%"></div>
      <div class="bar-label">${escapeHtml(d.label)}</div>
    </div>`).join('') : '<div class="empty-state">Топтар әлі қосылмаған</div>';
}

/** Соңғы әрекеттер: кім, не істеді, қашан */
function renderActivities(items) {
  document.getElementById('activityList').innerHTML = items.map(a => `
    <div class="list-item">
      <div><strong>${escapeHtml(a.user_name || 'Жүйе')}</strong>: ${escapeHtml(a.text)}</div>
      <div class="muted">${escapeHtml(a.time)}</div>
    </div>`).join('') || '<div class="empty-state">Әрекеттер жоқ</div>';
}

/** Оқытушының өз сабақ кестесі */
function renderUpcoming(items) {
  document.getElementById('upcomingList').innerHTML = items.map(l => `
    <div class="list-item">
      <div><strong>${escapeHtml(l.subject_name)}</strong>
        <div class="muted">${escapeHtml(l.group_name)} тобы · ${escapeHtml(l.room || '—')} бөлме</div></div>
      <span class="badge badge-info">${escapeHtml(l.day)} ${escapeHtml(l.start_time)}</span>
    </div>`).join('') || '<div class="empty-state">Сабақ кестесі әлі толтырылмаған. «Сабақ кестесі» бөлімінен қосыңыз.</div>';
}

document.addEventListener('DOMContentLoaded', async () => {
  const me = await requireAuth(['admin', 'teacher']);
  if (!me) return;

  document.getElementById('todayText').textContent =
    new Date().toLocaleDateString('kk-KZ', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const roleText = me.role === 'admin' ? 'Әкімші ретінде кірдіңіз: барлық мәліметтер сізге көрінеді.' : 'Оқытушы ретінде кірдіңіз.';
  document.getElementById('welcome').innerHTML =
    `<h2>Қош келдіңіз, ${escapeHtml(me.name)}!</h2><p>${roleText}</p>`;

  try {
    const data = await apiGet('/api/dashboard');
    renderStats(data.stats);
    renderChart(data.chart);
    renderActivities(data.activities);
    renderUpcoming(data.upcoming);
  } catch (err) {
    notifyError(err);
  }
});
