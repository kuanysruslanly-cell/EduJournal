/* auth.js — кіру, мұғалімдерді тіркеу, сессияны тексеру және шығу */

let mePromise = null;

/** Ағымдағы пайдаланушы (сервер /api/me; бір рет сұралып кэштеледі) */
function getMe() {
  if (!mePromise) {
    mePromise = apiGet('/api/me').catch(() => null);
  }
  return mePromise;
}

/** Бетке кіруді тексеру. Рөл сәйкес келмесе dashboard-қа бағыттайды. */
async function requireAuth(allowedRoles) {
  const me = await getMe();
  if (!me) {
    window.location.href = 'index.html';
    return null;
  }
  if (allowedRoles && !allowedRoles.includes(me.role)) {
    window.location.href = 'dashboard.html';
    return null;
  }
  window.currentUser = me;
  return me;
}

/** Жүйеден шығу: серверде сессияны жою */
async function logout() {
  try {
    await apiPost('/api/logout');
  } finally {
    mePromise = null;
    window.location.href = 'index.html';
  }
}

/** Қате хабарламасын өрісте көрсету (тек бір өрісте бос болмаса) */
function setErr(id, msg) {
  document.getElementById(id).textContent = msg;
}

/** Тіркелу формасын тексеру (клиентте) және серверге жіберу */
async function submitRegister(e) {
  e.preventDefault();
  const ids = ['rNameErr', 'rSubjectErr', 'rPhoneErr', 'rEmailErr', 'rUsernameErr', 'rPasswordErr', 'rPassword2Err', 'regError'];
  ids.forEach(id => setErr(id, ''));

  const data = {
    full_name: document.getElementById('rName').value.trim(),
    subject: document.getElementById('rSubject').value.trim(),
    phone: document.getElementById('rPhone').value.trim(),
    email: document.getElementById('rEmail').value.trim(),
    username: document.getElementById('rUsername').value.trim(),
    password: document.getElementById('rPassword').value,
  };
  const password2 = document.getElementById('rPassword2').value;
  let ok = true;
  if (data.full_name.length < 5 || !data.full_name.includes(' ')) { setErr('rNameErr', 'Толық аты-жөніңізді енгізіңіз'); ok = false; }
  if (!data.subject) { setErr('rSubjectErr', 'Пәніңізді көрсетіңіз'); ok = false; }
  if (!/^\+?[0-9\s()-]{10,20}$/.test(data.phone)) { setErr('rPhoneErr', 'Телефон дұрыс емес'); ok = false; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) { setErr('rEmailErr', 'Email дұрыс емес'); ok = false; }
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(data.username)) { setErr('rUsernameErr', 'Логин 3–32 таңба: латын әріптері, сандар, _ . -'); ok = false; }
  if (data.password.length < 6) { setErr('rPasswordErr', 'Құпиясөз кемінде 6 таңба болуы керек'); ok = false; }
  if (data.password !== password2) { setErr('rPassword2Err', 'Құпиясөздер сәйкес келмейді'); ok = false; }
  if (!ok) return;

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    await apiPost('/api/register', data);
    showToast('Тіркелу сәтті өтті!', 'success');
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
  } catch (err) {
    setErr('regError', err.message);
  } finally {
    btn.disabled = false;
  }
}

/** Кіру формасы */
async function submitLogin(e) {
  e.preventDefault();
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const remember = document.getElementById('remember').checked;
  setErr('usernameError', username ? '' : 'Логинді енгізіңіз');
  setErr('passwordError', password ? '' : 'Құпиясөзді енгізіңіз');
  setErr('formError', '');
  if (!username || !password) return;

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    await apiPost('/api/login', { username, password, remember });
    showToast('Сәтті кірдіңіз!', 'success');
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 400);
  } catch (err) {
    setErr('formError', err.message);
  } finally {
    btn.disabled = false;
  }
}

/** Кіру/Тіркелу қойындары мен формаларын инициализациялау (тек index.html) */
function initLoginPage() {
  const loginForm = document.getElementById('loginForm');
  if (!loginForm) return;
  const registerForm = document.getElementById('registerForm');

  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const isLogin = tab.dataset.tab === 'login';
      loginForm.classList.toggle('hidden', !isLogin);
      registerForm.classList.toggle('hidden', isLogin);
    });
  });

  const togglePw = document.getElementById('togglePw');
  const pwInput = document.getElementById('password');
  togglePw.addEventListener('click', () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    togglePw.textContent = show ? '🙈' : '👁️';
  });

  loginForm.addEventListener('submit', submitLogin);
  registerForm.addEventListener('submit', submitRegister);

  // Пәндер тізімі тек кірген пайдаланушыға қолжетімді, сондықтан тіркелу формасында ұсынылмайды
}

document.addEventListener('DOMContentLoaded', initLoginPage);
