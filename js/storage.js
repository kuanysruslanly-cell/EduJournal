/* storage.js — Flask серверіне сұраулар жіберетін ортақ API клиенті.
   Барлық деректер серверде (SQLite). Браузерде тек cookie-сессия сақталады. */

/** Серверге сұрау жіберу. Қате болса Error тастайды (хабарламасы серверден). */
async function api(method, url, data) {
  // Өзгертетін барлық сұрау JSON болуы керек (сервердің CSRF қорғанысы үшін)
  const options = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(data === undefined ? {} : data);
  }
  let response;
  try {
    response = await fetch(url, options);
  } catch (networkError) {
    throw new Error('Сервермен байланыс жоқ. python app.py командасы іске қосулы ма?');
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch (e) {
    payload = null;
  }
  if (response.status === 401 && !window.location.pathname.endsWith('index.html') && window.location.pathname !== '/') {
    window.location.href = 'index.html';
  }
  if (!response.ok) {
    throw new Error((payload && payload.error) || `Қате орын алды (${response.status})`);
  }
  return payload;
}

const apiGet = (url) => api('GET', url);
const apiPost = (url, data) => api('POST', url, data);
const apiPut = (url, data) => api('PUT', url, data);
const apiDelete = (url) => api('DELETE', url);

/** Қате хабарламасын экранда toast арқылы көрсету */
function notifyError(err) {
  showToast(err.message || 'Қате орын алды', 'error');
}
