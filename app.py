"""
EduJournal — Flask серверлік жүйесі (колледж электрондық журналы).

Рөлдер:
  * admin   — бірінші тіркелген аккаунт. Барлығын көреді және басқарады,
              оқытушылардың жеке деректерін және барлық әрекет журналын көреді.
  * teacher — мұғалімдер өздері тіркеледі. Студенттер, журнал, қатысу, кесте.
              Басқа оқытушылардың жеке деректерін (телефон, email) көрмейді.

Орнату:      pip install -r requirements.txt
Іске қосу:   python app.py            (порт 8000)
Ашу:         http://localhost:8000
Басқа құрылғыдан: EDUJOURNAL_HOST=0.0.0.0 python app.py
"""
import csv
import io
import os
import re
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta
from functools import wraps

from flask import Flask, Response, abort, g, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
print("BASE_DIR:", BASE_DIR)
print("CSS EXISTS:", os.path.exists(os.path.join(BASE_DIR, 'css')))
print("STYLE EXISTS:", os.path.exists(os.path.join(BASE_DIR, 'css', 'style.css')))


DB_PATH = os.environ.get('EDUJOURNAL_DB') or os.path.join(BASE_DIR, 'edujournal.db')
STATIC_EXT = ('.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.svg', '.ico', '.webp')
DAYS = ['Дүйсенбі', 'Сейсенбі', 'Сәрсенбі', 'Бейсенбі', 'Жұма', 'Сенбі']
STATUSES = ('present', 'late', 'absent')
STATUS_LABELS = {'present': 'Келді', 'late': 'Кешікті', 'absent': 'Келмеді'}
ROLE_NAMES = {'admin': 'Әкімші', 'teacher': 'Оқытушы'}
NB = 'НБ'  # Оқудан қатысмады (баға ретінде 0 балл)

EMAIL_RE = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
PHONE_RE = re.compile(r'^\+?[0-9\s()-]{10,20}$')
USERNAME_RE = re.compile(r'^[A-Za-z0-9_.-]{3,32}$')

app = Flask(__name__, static_folder=None)
app.config.update(
    SECRET_KEY=os.environ.get('EDUJOURNAL_SECRET') or secrets.token_hex(32),
    SESSION_COOKIE_HTTPONLY=True,       # JavaScript cookie-ге қол жеткізе алмайды
    SESSION_COOKIE_SAMESITE='Lax',      # CSRF-тан қорғаныс
    PERMANENT_SESSION_LIFETIME=timedelta(days=14),
    MAX_CONTENT_LENGTH=256 * 1024,
)

# ---------------------------------------------------------------------------
# Деректер қоры
# ---------------------------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'teacher')),
    theme TEXT NOT NULL DEFAULT 'light',
    anim INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS teachers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS groups_list (
    name TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    group_name TEXT NOT NULL REFERENCES groups_list(name) ON UPDATE CASCADE,
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS journal_meta (
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    group_name TEXT NOT NULL REFERENCES groups_list(name) ON DELETE CASCADE,
    lessons INTEGER NOT NULL DEFAULT 0,
    hours REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (subject_id, group_name)
);
CREATE TABLE IF NOT EXISTS journal_columns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    group_name TEXT NOT NULL REFERENCES groups_list(name) ON DELETE CASCADE,
    lesson_date TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (subject_id, group_name, lesson_date)
);
CREATE TABLE IF NOT EXISTS grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    column_id INTEGER NOT NULL REFERENCES journal_columns(id) ON DELETE CASCADE,
    value TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (student_id, column_id)
);
CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    att_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present', 'late', 'absent')),
    recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (student_id, att_date)
);
CREATE TABLE IF NOT EXISTS schedule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    group_name TEXT NOT NULL REFERENCES groups_list(name) ON DELETE CASCADE,
    room TEXT NOT NULL DEFAULT '',
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""


def now_str():
    return datetime.now().strftime('%Y-%m-%d %H:%M:%S')


def init_db():
    """Кестелерді жасау. Деректер бос басталады: алғашқы аккаунтты өзі тіркейді."""
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute('PRAGMA foreign_keys = ON')
        conn.execute('PRAGMA journal_mode = WAL')
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()


def get_db():
    """Сұрау үшін дерекқор қосылымы (g ішінде)."""
    if 'db' not in g:
        conn = sqlite3.connect(DB_PATH, timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute('PRAGMA foreign_keys = ON')
        g.db = conn
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop('db', None)
    if db is not None:
        db.close()


def query(sql, params=()):
    return [dict(r) for r in get_db().execute(sql, params).fetchall()]


def one(sql, params=()):
    row = get_db().execute(sql, params).fetchone()
    return dict(row) if row else None


def execute(sql, params=()):
    cur = get_db().execute(sql, params)
    get_db().commit()
    return cur


def log_activity(text):
    """Әрекет журналына жазу: кім, не істеді, қашан."""
    user = current_user()
    get_db().execute('INSERT INTO activities (user_id, text, created_at) VALUES (?,?,?)',
                     (user['id'] if user else None, text, now_str()))


def ensure_subject(name):
    get_db().execute('INSERT OR IGNORE INTO subjects (name) VALUES (?)', (name,))


def ensure_group(name):
    get_db().execute('INSERT OR IGNORE INTO groups_list (name) VALUES (?)', (name,))


# ---------------------------------------------------------------------------
# Көмекші функциялар: қателер, валидация, авторизация
# ---------------------------------------------------------------------------

def err(status, message):
    return jsonify({'error': message}), status


def body():
    return request.get_json(silent=True) or {}


def text_field(data, key, max_len=120):
    value = data.get(key)
    return value.strip()[:max_len] if isinstance(value, str) else ''


def valid_date(value):
    try:
        datetime.strptime(value, '%Y-%m-%d')
        return True
    except (TypeError, ValueError):
        return False


def valid_time(value):
    try:
        datetime.strptime(value, '%H:%M')
        return True
    except (TypeError, ValueError):
        return False


def validate_contacts(phone, email):
    if not PHONE_RE.match(phone):
        return 'Телефон нөмірі дұрыс емес'
    if not EMAIL_RE.match(email):
        return 'Email дұрыс емес'
    return None


def parse_grade(raw):
    """Баға мәнін тексеру. (сақталатын мәтін, қате) қайтарады. Бос мән → '' (өшіру)."""
    if raw is None or (isinstance(raw, str) and raw.strip() == ''):
        return '', None
    if isinstance(raw, str) and raw.strip().upper() == NB:
        return NB, None
    try:
        num = float(raw)
    except (TypeError, ValueError):
        return None, 'Баға сан немесе НБ болуы керек'
    if not (0 <= num <= 100):
        return None, 'Баға 0-ден 100-ге дейін болуы керек'
    return (str(int(num)) if num.is_integer() else str(round(num, 2))), None


def current_user():
    """Сессиядағы пайдаланушы (бір сұрау ішінде кэштеледі)."""
    if 'user' in g:
        return g.user
    user = None
    uid = session.get('uid')
    if uid:
        user = one("""SELECT u.id, u.username, u.role, u.theme, u.anim,
                             t.id AS teacher_id, t.full_name AS name, t.subject, t.phone, t.email
                      FROM users u LEFT JOIN teachers t ON t.user_id = u.id WHERE u.id = ?""", (uid,))
        if user is None:
            session.clear()
    g.user = user
    return user


def public_user(user):
    return {
        'id': user['id'], 'username': user['username'], 'role': user['role'],
        'role_name': ROLE_NAMES[user['role']], 'teacher_id': user['teacher_id'],
        'name': user['name'] or '', 'subject': user['subject'] or '',
        'phone': user['phone'] or '', 'email': user['email'] or '',
        'settings': {'theme': user['theme'], 'anim': bool(user['anim'])},
    }


def login_required(roles=None):
    """Маршрутты тек кірген және рұқсаты бар пайдаланушыларға ашу (рөлді СЕРВЕРДЕ тексереді)."""
    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            user = current_user()
            if user is None:
                return err(401, 'Жүйеге кіру қажет')
            if roles and user['role'] not in roles:
                return err(403, 'Бұл әрекетке рұқсатыңыз жоқ')
            return view(*args, **kwargs)
        return wrapper
    return decorator


@app.before_request
def csrf_guard():
    """Барлық өзгертетін API сұрауы JSON болуы керек. Басқа сайттан форма арқылы жіберу мүмкін емес."""
    if request.path.startswith('/api/') and request.method not in ('GET', 'HEAD', 'OPTIONS'):
        if not request.is_json:
            return err(415, 'Сұрау JSON форматында болуы керек')


# ---------------------------------------------------------------------------
# Статикалық беттер
# ---------------------------------------------------------------------------

@app.route('/')
def index_page():
    return send_from_directory(BASE_DIR, 'index.html')

@app.route('/css/<path:filename>')
def serve_css(filename):
    return send_from_directory(os.path.join(BASE_DIR, 'css'), filename)

@app.route('/js/<path:filename>')
def serve_js(filename):
    return send_from_directory(os.path.join(BASE_DIR, 'js'), filename)

@app.route('/assets/<path:filename>')
def serve_assets(filename):
    return send_from_directory(os.path.join(BASE_DIR, 'assets'), filename)


@app.route('/<path:filename>')
def static_files(filename):
    if not filename.lower().endswith(STATIC_EXT):
        abort(404)
    return send_from_directory(BASE_DIR, filename)


# ---------------------------------------------------------------------------
# Тіркелу, кіру, профиль
# ---------------------------------------------------------------------------

LOGIN_FAILS = {}
LOGIN_LOCK = threading.Lock()
MAX_FAILS = 5
FAIL_WINDOW = timedelta(minutes=5)


def login_blocked(key):
    with LOGIN_LOCK:
        now = datetime.now()
        fails = [t for t in LOGIN_FAILS.get(key, []) if now - t < FAIL_WINDOW]
        LOGIN_FAILS[key] = fails
        return len(fails) >= MAX_FAILS


def record_login_fail(key):
    with LOGIN_LOCK:
        LOGIN_FAILS.setdefault(key, []).append(datetime.now())


@app.post('/api/register')
def api_register():
    """Мұғалім өзі тіркеледі: деректерін толтырады, логин мен құпиясөз қояды.
    Бірінші тіркелген аккаунт автоматты түрде әкімші болады."""
    data = body()
    full_name = text_field(data, 'full_name')
    subject = text_field(data, 'subject', 80)
    phone = text_field(data, 'phone', 30)
    email = text_field(data, 'email', 120)
    username = text_field(data, 'username', 32)
    password = data.get('password') if isinstance(data.get('password'), str) else ''

    if len(full_name) < 5 or ' ' not in full_name:
        return err(400, 'Толық аты-жөніңізді енгізіңіз (кемінде екі сөз)')
    if not subject:
        return err(400, 'Пәніңізді көрсетіңіз')
    problem = validate_contacts(phone, email)
    if problem:
        return err(400, problem)
    if not USERNAME_RE.match(username):
        return err(400, 'Логин 3–32 таңба: латын әріптері, сандар, _ . - ғана')
    if len(password) < 6:
        return err(400, 'Құпиясөз кемінде 6 таңба болуы керек')
    if one('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE', (username,)):
        return err(400, 'Бұл логин бос емес, басқасын таңдаңыз')

    db = get_db()
    try:
        first_user = db.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 0
        role = 'admin' if first_user else 'teacher'
        cur = db.execute('INSERT INTO users (username, password_hash, role, created_at) VALUES (?,?,?,?)',
                         (username, generate_password_hash(password), role, now_str()))
        user_id = cur.lastrowid
        db.execute('INSERT INTO teachers (user_id, full_name, subject, phone, email) VALUES (?,?,?,?,?)',
                   (user_id, full_name, subject, phone, email))
        ensure_subject(subject)
        db.commit()
    except sqlite3.IntegrityError:
        db.rollback()
        return err(400, 'Бұл логин бос емес, басқасын таңдаңыз')

    session.clear()
    session['uid'] = user_id
    session.permanent = True
    g.pop('user', None)
    log_activity(f'{full_name} тіркелді ({ROLE_NAMES[role]})')
    db.commit()
    return jsonify(public_user(current_user())), 201


@app.post('/api/login')
def api_login():
    data = body()
    username = text_field(data, 'username', 32)
    password = data.get('password') if isinstance(data.get('password'), str) else ''
    if not username or not password:
        return err(400, 'Логин мен құпиясөзді енгізіңіз')
    key = (request.remote_addr, username.lower())
    if login_blocked(key):
        return err(429, 'Тым көп сәтсіз әрекет. 5 минуттан кейін қайталаңыз.')
    row = one('SELECT id, password_hash FROM users WHERE username = ? COLLATE NOCASE', (username,))
    if row is None or not check_password_hash(row['password_hash'], password):
        record_login_fail(key)
        return err(401, 'Логин немесе құпиясөз қате')
    with LOGIN_LOCK:
        LOGIN_FAILS.pop(key, None)
    session.clear()
    session['uid'] = row['id']
    session.permanent = bool(data.get('remember'))
    g.pop('user', None)
    return jsonify(public_user(current_user()))


@app.post('/api/logout')
def api_logout():
    session.clear()
    return jsonify({'ok': True})


@app.get('/api/me')
@login_required()
def api_me():
    return jsonify(public_user(current_user()))


@app.put('/api/me')
@login_required()
def api_update_me():
    user = current_user()
    data = body()
    name = text_field(data, 'name')
    subject = text_field(data, 'subject', 80)
    phone = text_field(data, 'phone', 30)
    email = text_field(data, 'email', 120)
    if len(name) < 5 or ' ' not in name:
        return err(400, 'Толық аты-жөніңізді енгізіңіз')
    if not subject:
        return err(400, 'Пәніңізді көрсетіңіз')
    problem = validate_contacts(phone, email)
    if problem:
        return err(400, problem)
    db = get_db()
    db.execute('UPDATE teachers SET full_name=?, subject=?, phone=?, email=? WHERE user_id=?',
               (name, subject, phone, email, user['id']))
    ensure_subject(subject)
    db.commit()
    return jsonify(public_user(current_user()))


@app.put('/api/me/password')
@login_required()
def api_change_password():
    user = current_user()
    data = body()
    old_pw = data.get('old_password') if isinstance(data.get('old_password'), str) else ''
    new_pw = data.get('new_password') if isinstance(data.get('new_password'), str) else ''
    row = one('SELECT password_hash FROM users WHERE id = ?', (user['id'],))
    if not check_password_hash(row['password_hash'], old_pw):
        return err(400, 'Ескі құпиясөз қате')
    if len(new_pw) < 6:
        return err(400, 'Жаңа құпиясөз кемінде 6 таңба болуы керек')
    execute('UPDATE users SET password_hash = ? WHERE id = ?', (generate_password_hash(new_pw), user['id']))
    return jsonify({'ok': True})


@app.put('/api/me/settings')
@login_required()
def api_update_settings():
    user = current_user()
    data = body()
    theme = data.get('theme') if data.get('theme') in ('light', 'dark') else user['theme']
    anim = 1 if data.get('anim', bool(user['anim'])) else 0
    execute('UPDATE users SET theme = ?, anim = ? WHERE id = ?', (theme, anim, user['id']))
    return jsonify({'theme': theme, 'anim': bool(anim)})


# ---------------------------------------------------------------------------
# Оқытушылар: барлық тіркелгендер көрінеді. Жеке деректерді тек әкімші көреді.
# ---------------------------------------------------------------------------

def teacher_view(row, is_admin):
    item = {'id': row['id'], 'name': row['name'], 'subject': row['subject'], 'role': row['role']}
    if is_admin:
        item.update({'phone': row['phone'], 'email': row['email'], 'user_id': row['user_id']})
    return item


@app.get('/api/teachers')
@login_required()
def api_teachers():
    user = current_user()
    q = request.args.get('q', '').strip().lower()
    rows = query("""SELECT t.id, t.user_id, t.full_name AS name, t.subject, t.phone, t.email, u.role
                    FROM teachers t JOIN users u ON u.id = t.user_id ORDER BY t.full_name""")
    rows = [r for r in rows if not q or q in r['name'].lower() or q in r['subject'].lower()]
    return jsonify([teacher_view(r, user['role'] == 'admin') for r in rows])


@app.put('/api/teachers/<int:tid>')
@login_required(('admin',))
def api_update_teacher(tid):
    if not one('SELECT 1 FROM teachers WHERE id = ?', (tid,)):
        return err(404, 'Оқытушы табылмады')
    data = body()
    name = text_field(data, 'name')
    subject = text_field(data, 'subject', 80)
    phone = text_field(data, 'phone', 30)
    email = text_field(data, 'email', 120)
    if len(name) < 5:
        return err(400, 'Аты-жөнін толық енгізіңіз')
    if not subject:
        return err(400, 'Пәнді көрсетіңіз')
    problem = validate_contacts(phone, email)
    if problem:
        return err(400, problem)
    db = get_db()
    db.execute('UPDATE teachers SET full_name=?, subject=?, phone=?, email=? WHERE id=?',
               (name, subject, phone, email, tid))
    ensure_subject(subject)
    log_activity(f'Оқытушы деректері өзгертілді: {name}')
    db.commit()
    return jsonify({'ok': True})


@app.delete('/api/teachers/<int:tid>')
@login_required(('admin',))
def api_delete_teacher(tid):
    user = current_user()
    row = one('SELECT id, user_id, full_name FROM teachers WHERE id = ?', (tid,))
    if not row:
        return err(404, 'Оқытушы табылмады')
    if row['user_id'] == user['id']:
        return err(400, 'Өз аккаунтыңызды өшіре алмайсыз')
    db = get_db()
    log_activity(f'Оқытушы аккаунты өшірілді: {row["full_name"]}')
    db.execute('DELETE FROM users WHERE id = ?', (row['user_id'],))  # teachers жолы CASCADE арқылы өшеді
    db.commit()
    return jsonify({'ok': True})


# ---------------------------------------------------------------------------
# Пәндер және топтар
# ---------------------------------------------------------------------------

@app.get('/api/subjects')
@login_required()
def api_subjects():
    subjects = query('SELECT id, name FROM subjects ORDER BY name')
    teachers = query('SELECT full_name, subject FROM teachers')
    for s in subjects:
        s['teachers'] = [t['full_name'] for t in teachers if t['subject'].strip().lower() == s['name'].lower()]
    return jsonify(subjects)


@app.post('/api/subjects')
@login_required(('admin', 'teacher'))
def api_create_subject():
    name = text_field(body(), 'name', 80)
    if len(name) < 2:
        return err(400, 'Пән атауын енгізіңіз')
    if one('SELECT 1 FROM subjects WHERE name = ? COLLATE NOCASE', (name,)):
        return err(400, 'Мұндай пән бар')
    execute('INSERT INTO subjects (name) VALUES (?)', (name,))
    return jsonify({'ok': True}), 201


@app.get('/api/groups')
@login_required()
def api_groups():
    return jsonify([r['name'] for r in query('SELECT name FROM groups_list ORDER BY name')])


@app.post('/api/groups')
@login_required(('admin', 'teacher'))
def api_create_group():
    name = text_field(body(), 'name', 20)
    if not name:
        return err(400, 'Топ атауын енгізіңіз')
    ensure_group(name)
    get_db().commit()
    return jsonify({'name': name}), 201

@app.put('/api/groups/<old_name>')
@login_required(('admin', 'teacher'))
def api_update_group(old_name):
    name = text_field(body(), 'name', 20)

    if not name:
        return err(400, 'Топ атауын енгізіңіз')

    if not one('SELECT name FROM groups_list WHERE name = ?', (old_name,)):
        return err(404, 'Топ табылмады')

    if one('SELECT name FROM groups_list WHERE name = ? COLLATE NOCASE AND name != ?', (name, old_name)):
        return err(400, 'Мұндай топ бар')

    db = get_db()

    for table in ('journal_meta', 'journal_columns', 'schedule'):
        if one(f'SELECT 1 FROM {table} WHERE group_name = ? LIMIT 1', (old_name,)):
            return err(400, 'Бұл топта журнал немесе сабақ кестесі бар. Әзірге атауын өзгерту мүмкін емес.')

    db.execute(
        'UPDATE groups_list SET name = ? WHERE name = ?',
        (name, old_name)
    )
    db.commit()

    return jsonify({'ok': True, 'name': name})


@app.delete('/api/groups/<old_name>')
@login_required(('admin', 'teacher'))
def api_delete_group(old_name):
    if not one('SELECT name FROM groups_list WHERE name = ?', (old_name,)):
        return err(404, 'Топ табылмады')

    for table in ('students', 'journal_meta', 'journal_columns', 'schedule'):
        if one(f'SELECT 1 FROM {table} WHERE group_name = ? LIMIT 1', (old_name,)):
            return err(400, 'Бұл топта студенттер немесе журнал деректері бар. Алдымен оларды басқа топқа ауыстырыңыз.')

    db = get_db()
    db.execute('DELETE FROM groups_list WHERE name = ?', (old_name,))
    db.commit()

    return jsonify({'ok': True})

# ---------------------------------------------------------------------------
# Студенттер (admin және teacher басқарады: қосады, өзгертеді, өшіреді)
# ---------------------------------------------------------------------------

def student_payload(data):
    name = text_field(data, 'name')
    group = text_field(data, 'group_name', 20)
    phone = text_field(data, 'phone', 30)
    email = text_field(data, 'email', 120)
    if len(name) < 5 or ' ' not in name:
        return None, 'Толық аты-жөнін енгізіңіз (кемінде екі сөз)'
    if not group:
        return None, 'Топты көрсетіңіз'
    problem = validate_contacts(phone, email)
    if problem:
        return None, problem
    return {'name': name, 'group_name': group, 'phone': phone, 'email': email}, None


@app.get('/api/students')
@login_required(('admin', 'teacher'))
def api_students():
    q = request.args.get('q', '').strip().lower()
    group = request.args.get('group', '')
    items = query('SELECT id, full_name AS name, group_name, phone, email FROM students ORDER BY group_name, full_name')
    return jsonify([s for s in items
                    if (not q or q in s['name'].lower() or q in s['phone'] or q in s['email'].lower())
                    and (not group or s['group_name'] == group)])


@app.get('/api/students/<int:sid>')
@login_required(('admin', 'teacher'))
def api_student_detail(sid):
    s = one('SELECT id, full_name AS name, group_name, phone, email FROM students WHERE id = ?', (sid,))
    if not s:
        return err(404, 'Студент табылмады')
    gs = query("""SELECT g.value FROM grades g WHERE g.student_id = ?""", (sid,))
    nums = [float(x['value']) for x in gs if x['value'] != NB]
    s['avg'] = round(sum(nums) / len(nums), 1) if nums else 0
    s['grade_count'] = len(gs)
    return jsonify(s)


@app.post('/api/students')
@login_required(('admin', 'teacher'))
def api_create_student():
    payload, problem = student_payload(body())
    if problem:
        return err(400, problem)
    user = current_user()
    db = get_db()
    ensure_group(payload['group_name'])
    cur = db.execute('INSERT INTO students (full_name, group_name, phone, email, created_by) VALUES (?,?,?,?,?)',
                     (payload['name'], payload['group_name'], payload['phone'], payload['email'], user['id']))
    log_activity(f"Студент қосылды: {payload['name']} ({payload['group_name']})")
    db.commit()
    return jsonify({'id': cur.lastrowid, **payload}), 201


@app.put('/api/students/<int:sid>')
@login_required(('admin', 'teacher'))
def api_update_student(sid):
    if not one('SELECT 1 FROM students WHERE id = ?', (sid,)):
        return err(404, 'Студент табылмады')
    payload, problem = student_payload(body())
    if problem:
        return err(400, problem)
    db = get_db()
    ensure_group(payload['group_name'])
    db.execute('UPDATE students SET full_name=?, group_name=?, phone=?, email=? WHERE id=?',
               (payload['name'], payload['group_name'], payload['phone'], payload['email'], sid))
    log_activity(f"Студент деректері өзгертілді: {payload['name']}")
    db.commit()
    return jsonify({'id': sid, **payload})


@app.delete('/api/students/<int:sid>')
@login_required(('admin', 'teacher'))
def api_delete_student(sid):
    s = one('SELECT full_name FROM students WHERE id = ?', (sid,))
    if not s:
        return err(404, 'Студент табылмады')
    db = get_db()
    log_activity(f"Студент өшірілді: {s['full_name']}")
    db.execute('DELETE FROM students WHERE id = ?', (sid,))  # баға мен қатысу CASCADE арқылы өшеді
    db.commit()
    return jsonify({'ok': True})


# ---------------------------------------------------------------------------
# Электрондық журнал (Excel сияқты кесте): жол — студент, баған — күн
# ---------------------------------------------------------------------------

def journal_meta(subject_id, group):
    meta = one('SELECT lessons, hours FROM journal_meta WHERE subject_id = ? AND group_name = ?', (subject_id, group))
    return meta or {'lessons': 0, 'hours': 0}


@app.get('/api/journal')
@login_required(('admin', 'teacher'))
def api_journal():
    try:
        subject_id = int(request.args.get('subject_id', ''))
    except ValueError:
        return err(400, 'Пәнді таңдаңыз')
    group = request.args.get('group', '').strip()
    q = request.args.get('q', '').strip().lower()
    if not group:
        return err(400, 'Топты таңдаңыз')
    subject = one('SELECT id, name FROM subjects WHERE id = ?', (subject_id,))
    if not subject:
        return err(404, 'Пән табылмады')

    columns = query("""SELECT id, lesson_date AS date FROM journal_columns
                       WHERE subject_id = ? AND group_name = ? ORDER BY lesson_date, id""", (subject_id, group))
    students = query('SELECT id, full_name AS name, group_name FROM students WHERE group_name = ? ORDER BY full_name', (group,))
    students = [s for s in students if not q or q in s['name'].lower()]
    cells = query("""SELECT g.student_id, g.column_id, g.value FROM grades g
                     JOIN journal_columns c ON c.id = g.column_id
                     WHERE c.subject_id = ? AND c.group_name = ?""", (subject_id, group))
    by_student = {}
    for c in cells:
        by_student.setdefault(c['student_id'], {})[c['column_id']] = c['value']

    meta = journal_meta(subject_id, group)
    hours = float(meta['hours'] or 0)
    rows = []
    for s in students:
        values = by_student.get(s['id'], {})
        total = sum(float(v) for v in values.values() if v != NB)
        final = round(total / hours, 2) if hours > 0 else None
        rows.append({'student_id': s['id'], 'name': s['name'], 'group_name': s['group_name'],
                     'cells': values, 'total': round(total, 2), 'final': final})
    return jsonify({'subject': subject, 'group': group, 'lessons': meta['lessons'],
                    'hours': hours, 'columns': columns, 'rows': rows})


@app.put('/api/journal/meta')
@login_required(('admin', 'teacher'))
def api_journal_meta():
    data = body()
    try:
        subject_id = int(data.get('subject_id'))
        lessons = int(data.get('lessons', 0))
        hours = float(data.get('hours', 0))
    except (TypeError, ValueError):
        return err(400, 'Сабақтар саны мен сағаттар саны сан болуы керек')
    group = text_field(data, 'group_name', 20)
    if not one('SELECT 1 FROM subjects WHERE id = ?', (subject_id,)) or not group:
        return err(400, 'Пән мен топты таңдаңыз')
    if lessons < 0 or hours < 0 or lessons > 1000 or hours > 10000:
        return err(400, 'Мән дұрыс емес')
    db = get_db()
    db.execute("""INSERT INTO journal_meta (subject_id, group_name, lessons, hours) VALUES (?,?,?,?)
                  ON CONFLICT (subject_id, group_name) DO UPDATE SET lessons = excluded.lessons, hours = excluded.hours""",
               (subject_id, group, lessons, hours))
    db.commit()
    return jsonify({'ok': True})


@app.post('/api/journal/columns')
@login_required(('admin', 'teacher'))
def api_journal_add_column():
    data = body()
    try:
        subject_id = int(data.get('subject_id'))
    except (TypeError, ValueError):
        return err(400, 'Пәнді таңдаңыз')
    group = text_field(data, 'group_name', 20)
    date = data.get('date')
    if not one('SELECT 1 FROM subjects WHERE id = ?', (subject_id,)) or not group:
        return err(400, 'Пән мен топты таңдаңыз')
    if not isinstance(date, str) or not valid_date(date):
        return err(400, 'Күнді дұрыс көрсетіңіз')
    if one('SELECT 1 FROM journal_columns WHERE subject_id=? AND group_name=? AND lesson_date=?',
           (subject_id, group, date)):
        return err(400, 'Бұл күн бұрын қосылған')
    user = current_user()
    db = get_db()
    cur = db.execute('INSERT INTO journal_columns (subject_id, group_name, lesson_date, created_by) VALUES (?,?,?,?)',
                     (subject_id, group, date, user['id']))
    subj = one('SELECT name FROM subjects WHERE id = ?', (subject_id,))
    log_activity(f"Журналға күн қосылды: {subj['name']}, {group}, {date}")
    db.commit()
    return jsonify({'id': cur.lastrowid, 'date': date}), 201


@app.delete('/api/journal/columns/<int:cid>')
@login_required(('admin', 'teacher'))
def api_journal_delete_column(cid):
    col = one("""SELECT c.lesson_date, c.group_name, s.name AS subject_name FROM journal_columns c
                 JOIN subjects s ON s.id = c.subject_id WHERE c.id = ?""", (cid,))
    if not col:
        return err(404, 'Күн табылмады')
    db = get_db()
    log_activity(f"Журналдан күн өшірілді: {col['subject_name']}, {col['group_name']}, {col['lesson_date']}")
    db.execute('DELETE FROM journal_columns WHERE id = ?', (cid,))  # бағалар CASCADE арқылы өшеді
    db.commit()
    return jsonify({'ok': True})


@app.put('/api/grades')
@login_required(('admin', 'teacher'))
def api_set_grade():
    """Кестедегі бір ұяшықты сақтау. Бос мән — бағаны өшіру. НБ — оқудан қатысқан жоқ."""
    data = body()
    try:
        student_id = int(data.get('student_id'))
        column_id = int(data.get('column_id'))
    except (TypeError, ValueError):
        return err(400, 'Деректер дұрыс емес')
    value, problem = parse_grade(data.get('value'))
    if problem:
        return err(400, problem)
    info = one("""SELECT s.full_name AS student_name, s.group_name AS st_group, c.group_name, c.lesson_date,
                         sub.name AS subject_name
                  FROM students s, journal_columns c JOIN subjects sub ON sub.id = c.subject_id
                  WHERE s.id = ? AND c.id = ?""", (student_id, column_id))
    if not info or info['st_group'] != info['group_name']:
        return err(404, 'Студент немесе күн табылмады (топ сәйкес емес)')
    user = current_user()
    db = get_db()
    if value == '':
        db.execute('DELETE FROM grades WHERE student_id = ? AND column_id = ?', (student_id, column_id))
        log_activity(f"Баға өшірілді: {info['student_name']}, {info['subject_name']}, {info['lesson_date']}")
    else:
        db.execute("""INSERT INTO grades (student_id, column_id, value, updated_by, updated_at) VALUES (?,?,?,?,?)
                      ON CONFLICT (student_id, column_id) DO UPDATE SET value = excluded.value,
                      updated_by = excluded.updated_by, updated_at = excluded.updated_at""",
                   (student_id, column_id, value, user['id'], now_str()))
        log_activity(f"{info['student_name']}ға {info['subject_name']} пәнінен {value} қойылды ({info['lesson_date']})")
    db.commit()
    return jsonify({'ok': True, 'value': value})


# ---------------------------------------------------------------------------
# Қатысу
# ---------------------------------------------------------------------------

@app.get('/api/attendance')
@login_required(('admin', 'teacher'))
def api_attendance():
    date = request.args.get('date', datetime.now().strftime('%Y-%m-%d'))
    if not valid_date(date):
        return err(400, 'Күн форматы қате')
    group = request.args.get('group', '')
    students = query('SELECT id, full_name AS name, group_name FROM students WHERE (? = \'\' OR group_name = ?) ORDER BY full_name',
                     (group, group))
    recs = {r['student_id']: r['status'] for r in query('SELECT student_id, status FROM attendance WHERE att_date = ?', (date,))}
    rows = [{'student_id': s['id'], 'name': s['name'], 'group_name': s['group_name'],
             'status': recs.get(s['id'], 'present'), 'recorded': s['id'] in recs} for s in students]
    return jsonify({'date': date, 'rows': rows})


@app.put('/api/attendance')
@login_required(('admin', 'teacher'))
def api_save_attendance():
    data = body()
    date = data.get('date')
    records = data.get('records')
    if not isinstance(date, str) or not valid_date(date):
        return err(400, 'Күнді таңдаңыз')
    if not isinstance(records, list):
        return err(400, 'Деректер форматы қате')
    for rec in records:
        if not isinstance(rec, dict) or rec.get('status') not in STATUSES:
            return err(400, 'Қатысу күйі қате')
        if not isinstance(rec.get('student_id'), int) or not one('SELECT 1 FROM students WHERE id = ?', (rec['student_id'],)):
            return err(400, 'Студент табылмады')
    user = current_user()
    db = get_db()
    for rec in records:
        db.execute("""INSERT INTO attendance (student_id, att_date, status, recorded_by) VALUES (?,?,?,?)
                      ON CONFLICT (student_id, att_date) DO UPDATE SET status = excluded.status,
                      recorded_by = excluded.recorded_by""",
                   (rec['student_id'], date, rec['status'], user['id']))
    log_activity(f'{date} күнгі қатысу сақталды ({len(records)} студент)')
    db.commit()
    return jsonify({'ok': True, 'saved': len(records)})


# ---------------------------------------------------------------------------
# Сабақ кестесі: оқытушы тек өз кестесін көреді, әкімші барлығын
# ---------------------------------------------------------------------------

def sort_schedule(items):
    return sorted(items, key=lambda l: (DAYS.index(l['day']) if l['day'] in DAYS else 99, l['start_time']))


SCHEDULE_SQL = """SELECT sc.id, sc.teacher_id, sc.group_name, sc.room, sc.day_of_week, sc.start_time, sc.end_time,
                         sub.name AS subject_name, t.full_name AS teacher_name
                  FROM schedule sc
                  JOIN subjects sub ON sub.id = sc.subject_id
                  JOIN teachers t ON t.id = sc.teacher_id"""


def with_day(items):
    for it in items:
        it['day'] = DAYS[it['day_of_week'] - 1]
    return items


@app.get('/api/schedule')
@login_required()
def api_schedule():
    user = current_user()
    if user['role'] == 'admin':
        tid = request.args.get('teacher_id', '')
        if tid:
            items = query(SCHEDULE_SQL + ' WHERE sc.teacher_id = ?', (tid,))
        else:
            items = query(SCHEDULE_SQL)
    else:
        items = query(SCHEDULE_SQL + ' WHERE sc.teacher_id = ?', (user['teacher_id'],))
    return jsonify(sort_schedule(with_day(items)))


@app.post('/api/schedule')
@login_required(('admin', 'teacher'))
def api_add_lesson():
    user = current_user()
    data = body()
    try:
        subject_id = int(data.get('subject_id'))
        day = int(data.get('day_of_week'))
    except (TypeError, ValueError):
        return err(400, 'Пән мен күнді таңдаңыз')
    group = text_field(data, 'group_name', 20)
    room = text_field(data, 'room', 20)
    start, end = data.get('start_time', ''), data.get('end_time', '')
    if not one('SELECT 1 FROM subjects WHERE id = ?', (subject_id,)) or not group:
        return err(400, 'Пән мен топты таңдаңыз')
    if not (1 <= day <= 6):
        return err(400, 'Күн дұрыс емес')
    if not (valid_time(start) and valid_time(end)) or start >= end:
        return err(400, 'Уақытты дұрыс көрсетіңіз (бастау < аяқталу)')
    if not user['teacher_id']:
        return err(400, 'Оқытушы профилі табылмады')
    db = get_db()
    ensure_group(group)
    cur = db.execute("""INSERT INTO schedule (teacher_id, subject_id, group_name, room, day_of_week, start_time, end_time)
                        VALUES (?,?,?,?,?,?,?)""", (user['teacher_id'], subject_id, group, room, day, start, end))
    db.commit()
    return jsonify({'id': cur.lastrowid}), 201


@app.delete('/api/schedule/<int:lid>')
@login_required(('admin', 'teacher'))
def api_delete_lesson(lid):
    user = current_user()
    row = one('SELECT teacher_id FROM schedule WHERE id = ?', (lid,))
    if not row:
        return err(404, 'Сабақ табылмады')
    if user['role'] != 'admin' and row['teacher_id'] != user['teacher_id']:
        return err(403, 'Бұл сабақты өшіруге рұқсат жоқ')
    execute('DELETE FROM schedule WHERE id = ?', (lid,))
    return jsonify({'ok': True})


# ---------------------------------------------------------------------------
# Басты бет және әрекет журналы
# ---------------------------------------------------------------------------

@app.get('/api/dashboard')
@login_required()
def api_dashboard():
    user = current_user()
    count = lambda sql: one(sql)['c']
    stats = [
        {'icon': '👩‍🏫', 'label': 'Оқытушылар', 'value': count('SELECT COUNT(*) AS c FROM teachers')},
        {'icon': '🎓', 'label': 'Студенттер', 'value': count('SELECT COUNT(*) AS c FROM students')},
        {'icon': '👥', 'label': 'Топтар', 'value': count('SELECT COUNT(*) AS c FROM groups_list')},
        {'icon': '📚', 'label': 'Пәндер', 'value': count('SELECT COUNT(*) AS c FROM subjects')},
    ]
    chart = query("""SELECT gl.name AS label,
                            COALESCE(ROUND(AVG(CAST(g.value AS REAL))), 0) AS value
                     FROM groups_list gl
                     LEFT JOIN students s ON s.group_name = gl.name
                     LEFT JOIN grades g ON g.student_id = s.id AND g.value <> 'НБ'
                     GROUP BY gl.name ORDER BY gl.name""")
    activities = query("""SELECT a.text, a.created_at AS time, u.username AS user_name
                          FROM activities a LEFT JOIN users u ON u.id = a.user_id
                          ORDER BY a.id DESC LIMIT 8""")
    upcoming = sort_schedule(with_day(query(SCHEDULE_SQL + ' WHERE sc.teacher_id = ?', (user['teacher_id'],))))[:6]
    return jsonify({'stats': stats, 'chart': chart, 'activities': activities, 'upcoming': upcoming})


@app.get('/api/activities')
@login_required(('admin',))
def api_activities():
    """Әкімшіге ғана: кім, қашан, не істеді — толық журнал."""
    rows = query("""SELECT a.id, a.text, a.created_at, u.username AS user_name, t.full_name AS user_full_name
                    FROM activities a LEFT JOIN users u ON u.id = a.user_id
                    LEFT JOIN teachers t ON t.user_id = u.id
                    ORDER BY a.id DESC LIMIT 500""")
    return jsonify(rows)


# ---------------------------------------------------------------------------
# Есептер және CSV экспорты (admin, teacher)
# ---------------------------------------------------------------------------

def category(avg):
    if avg >= 85:
        return 'Жоғары'
    if avg >= 50:
        return 'Орташа'
    return 'Төмен'


def student_stats():
    result = []
    for s in query('SELECT id, full_name AS name, group_name FROM students ORDER BY full_name'):
        gs = query('SELECT value FROM grades WHERE student_id = ?', (s['id'],))
        nums = [float(g['value']) for g in gs if g['value'] != NB]
        att = query('SELECT status FROM attendance WHERE student_id = ?', (s['id'],))
        avg = round(sum(nums) / len(nums), 1) if nums else 0
        present = sum(1 for a in att if a['status'] == 'present')
        pct = round(present / len(att) * 100) if att else 0
        result.append({'id': s['id'], 'name': s['name'], 'group_name': s['group_name'],
                       'avg': avg, 'attendance': pct, 'category': category(avg)})
    return sorted(result, key=lambda r: r['avg'], reverse=True)


@app.get('/api/reports')
@login_required(('admin', 'teacher'))
def api_reports():
    rows = student_stats()
    overall_avg = round(sum(r['avg'] for r in rows) / len(rows), 1) if rows else 0
    overall_att = round(sum(r['attendance'] for r in rows) / len(rows)) if rows else 0
    counts = {'Жоғары': 0, 'Орташа': 0, 'Төмен': 0}
    for r in rows:
        counts[r['category']] += 1
    return jsonify({'overall_avg': overall_avg, 'overall_attendance': overall_att,
                    'students': len(rows), 'rows': rows, 'counts': counts})


@app.get('/api/reports/export/<kind>')
@login_required(('admin', 'teacher'))
def api_export(kind):
    buf = io.StringIO()
    writer = csv.writer(buf)
    if kind == 'grades':
        writer.writerow(['Студент', 'Топ', 'Пән', 'Күні', 'Баға', 'Қойған'])
        for r in query("""SELECT s.full_name, s.group_name, sub.name AS subject, c.lesson_date, g.value, u.username
                          FROM grades g JOIN students s ON s.id = g.student_id
                          JOIN journal_columns c ON c.id = g.column_id
                          JOIN subjects sub ON sub.id = c.subject_id
                          LEFT JOIN users u ON u.id = g.updated_by
                          ORDER BY c.lesson_date, s.full_name"""):
            writer.writerow([r['full_name'], r['group_name'], r['subject'], r['lesson_date'], r['value'], r['username'] or ''])
        filename = 'bagalar.csv'
    elif kind == 'attendance':
        writer.writerow(['Студент', 'Топ', 'Күні', 'Күйі'])
        for a in query("""SELECT s.full_name, s.group_name, a.att_date, a.status FROM attendance a
                          JOIN students s ON s.id = a.student_id ORDER BY a.att_date, s.full_name"""):
            writer.writerow([a['full_name'], a['group_name'], a['att_date'], STATUS_LABELS[a['status']]])
        filename = 'katysu.csv'
    else:
        return err(404, 'Есеп табылмады')
    return Response('\ufeff' + buf.getvalue(), mimetype='text/csv; charset=utf-8',
                    headers={'Content-Disposition': f'attachment; filename={filename}'})


# ---------------------------------------------------------------------------
# Іске қосу
# ---------------------------------------------------------------------------

init_db()  # кестелерді gunicorn арқылы да, тікелей де іске қосқанда жасайды

if __name__ == '__main__':
    port = int(os.environ.get('PORT') or os.environ.get('EDUJOURNAL_PORT', '8000'))
    host = os.environ.get('EDUJOURNAL_HOST', '127.0.0.1')
    print(f'EduJournal іске қосылды: http://localhost:{port}')
    app.run(host=host, port=port, debug=False, threaded=True)
