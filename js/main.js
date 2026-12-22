/* main.js — ортақ навигация, сайдбар, toast және көмекші функциялар */

const ROLE_NAMES = { admin: 'Әкімші', teacher: 'Оқытушы', student: 'Студент' };

const NAV_ITEMS = [
  { href: 'dashboard.html', label: 'Басты бет', icon: '🏠', roles: ['admin', 'teacher'] },
  { href: 'journal.html', label: 'Электрондық журнал', icon: '📘', roles: ['admin', 'teacher'] },
  { href: 'students.html', label: 'Студенттер', icon: '🎓', roles: ['admin', 'teacher'] },
  { href: 'groups.html', label: 'Топтар', icon: '👥', roles: ['admin', 'teacher'] },
  { href: 'attendance.html', label: 'Қатысу', icon: '✅', roles: ['admin', 'teacher'] },
  { href: 'schedule.html', label: 'Сабақ кестесі', icon: '🗓️', roles: ['admin', 'teacher'] },
  { href: 'teachers.html', label: 'Оқытушылар', icon: '👩‍🏫', roles: ['admin', 'teacher'] },
  { href: 'subjects.html', label: 'Пәндер', icon: '📚', roles: ['admin', 'teacher'] },
  { href: 'reports.html', label: 'Есептер', icon: '📊', roles: ['admin', 'teacher'] },
  { href: 'activity.html', label: 'Әрекет журналы', icon: '🧾', roles: ['admin'] },
  { href: 'profile.html', label: 'Профиль', icon: '👤', roles: ['admin', 'teacher'] },
  { href: 'settings.html', label: 'Баптаулар', icon: '⚙️', roles: ['admin', 'teacher'] }
];

/** Сайдбар мен пайдаланушы карточкасын салу */
async function renderShell(activePage) {
  const me = await requireAuth();
  if (!me) return;

  const sidebar = document.getElementById('sidebar');
  if (sidebar) {
    const links = NAV_ITEMS
      .filter(item => item.roles.includes(me.role))
      .map(item => `<a href="${item.href}" class="nav-link ${item.href === activePage ? 'active' : ''}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></a>`)
      .join('');
    sidebar.innerHTML = `
      <div class="brand">
      <img class="brand-logo" src="assets/images/polytech-logo.png" alt="Polytech">
      <span class="brand-name">EduJournal</span>
      </div>
      <nav class="nav-list">${links}</nav>
      <div class="sidebar-footer"><button class="btn-logout" id="logoutBtn">🚪 Шығу</button></div>`;
    document.getElementById('logoutBtn').addEventListener('click', logout);
  }

  const userBox = document.getElementById('userBox');
  if (userBox) {
    userBox.innerHTML = `<div class="avatar">${escapeHtml(me.name.charAt(0))}</div>
      <div><div class="user-name">${escapeHtml(me.name)}</div><div class="user-role">${ROLE_NAMES[me.role]}</div></div>`;
  }

  applyUserSettings(me.settings);
  setupMobileMenu();
}

/** Пайдаланушы баптауларын қолдану (қараңғы режим, анимация) */
function applyUserSettings(settings) {
  if (!settings) return;
  document.body.classList.toggle('dark', settings.theme === 'dark');
  document.body.classList.toggle('no-anim', settings.anim === false);
}

/** Мобильді сайдбарды ашу/жабу */
function setupMobileMenu() {
  const toggle = document.getElementById('menuToggle');
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('overlay');
  if (!toggle || !sidebar) return;

  const close = () => {
    sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('show');
  };
  toggle.addEventListener('click', () => {
    sidebar.classList.toggle('open');
    if (overlay) overlay.classList.toggle('show');
  });
  if (overlay) overlay.addEventListener('click', close);
}

/** HTML инъекциясын болдырмау үшін мәтінді қашыру */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : String(text);
  return div.innerHTML;
}

/** Уақытша хабарлама (toast) көрсету */
function showToast(message, type = 'success') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.classList.add('hide'), 2600);
  setTimeout(() => toast.remove(), 3000);
}

/** Баға мәнін 0–100 аралығында тексеру */
function isValidGrade(value) {
  const n = Number(value);
  return value !== '' && Number.isFinite(n) && n >= 0 && n <= 100;
}

/** Күнді ДД.АА.ЖЖЖЖ пішімінде қайтару */
function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

/** Бүгінгі күнді ЖЖЖЖ-АА-КК пішімінде алу (жергілікті уақыт бойынша) */
function todayISO() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Модальдың ашық/жабық күйі */
function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

document.addEventListener('DOMContentLoaded', () => {
  const page = window.location.pathname.split('/').pop() || 'index.html';
  if (page !== 'index.html' && page !== '') {
    renderShell(page);
  }
});
