"""EduJournal API тесттері: аутентификация, рөлдер, журнал, қатысу, кесте, есептер."""
import app as appmod
from conftest import register, login


def _logged(c, username):
    assert login(c, username).status_code == 200
    return c


def _make_subject_and_group(c, subject='Информатика', group='ИТ-21'):
    c.post('/api/subjects', json={'name': subject})
    c.post('/api/groups', json={'name': group})
    subjects = c.get('/api/subjects').get_json()
    return next(s['id'] for s in subjects if s['name'] == subject)


# ---------- аутентификация ----------

def test_first_account_is_admin_second_is_teacher(client):
    r1 = register(client, 'admin1')
    assert r1.status_code == 201 and r1.get_json()['role'] == 'admin'
    client.post('/api/logout', json={})
    r2 = register(client, 'teacher1', 'Берік Сапаров', 'Математика')
    assert r2.status_code == 201 and r2.get_json()['role'] == 'teacher'


def test_duplicate_username_rejected(admin):
    assert register(admin, 'ADMIN1').status_code == 400


def test_bad_email_and_short_password_rejected(client):
    r = client.post('/api/register', json={'full_name': 'Айгүл Серікова', 'subject': 'Информатика',
                                           'phone': '+7 701 111 22 33', 'email': 'bad', 'username': 'abc',
                                           'password': '123'})
    assert r.status_code == 400


def test_non_json_post_is_rejected_by_csrf_guard(client):
    r = client.post('/api/login', data='username=a&password=b', content_type='application/x-www-form-urlencoded')
    assert r.status_code == 415


def test_wrong_password_is_401(admin):
    assert login(admin, 'admin1', 'wrong-pass').status_code == 401


def test_brute_force_is_blocked_after_five_failures(admin):
    for _ in range(5):
        login(admin, 'admin1', 'nope-nope')
    assert login(admin, 'admin1', 'nope-nope').status_code == 429


def test_me_requires_login(client):
    assert client.get('/api/me').status_code == 401


# ---------- рөлдер және құпиялылық ----------

def test_teacher_cannot_see_contacts_but_admin_can(admin):
    teachers_admin = admin.get('/api/teachers').get_json()
    assert 'phone' in teachers_admin[0] and 'email' in teachers_admin[0]
    register(admin, 'teacher1', 'Берік Сапаров', 'Математика')
    _logged(admin, 'teacher1')
    teachers_teacher = admin.get('/api/teachers').get_json()
    assert all('phone' not in t and 'email' not in t for t in teachers_teacher)
    assert any(t['subject'] == 'Математика' for t in teachers_teacher)


def test_teacher_cannot_edit_teachers_or_read_activity(admin):
    register(admin, 'teacher1', 'Берік Сапаров', 'Математика')
    _logged(admin, 'teacher1')
    assert admin.put('/api/teachers/1', json={'name': 'Хакер Хакеров', 'subject': 'X',
                                              'phone': '+7 701 000 00 00', 'email': 'x@x.kz'}).status_code == 403
    assert admin.get('/api/activities').status_code == 403


def test_admin_cannot_delete_self(admin):
    me = admin.get('/api/me').get_json()
    assert admin.delete(f"/api/teachers/{me['teacher_id']}", json={}).status_code == 400


def test_admin_sees_all_activity(admin):
    register(admin, 'teacher1', 'Берік Сапаров', 'Математика')
    _logged(admin, 'admin1')
    rows = admin.get('/api/activities').get_json()
    assert isinstance(rows, list) and len(rows) > 0 and 'user_name' in rows[0]


# ---------- студенттер ----------

def test_student_crud_and_validation(teacher):
    _make_subject_and_group(teacher)
    bad = teacher.post('/api/students', json={'name': 'Бір', 'group_name': 'ИТ-21',
                                              'phone': '+7 707 123 45 67', 'email': 'a@b.kz'})
    assert bad.status_code == 400
    ok = teacher.post('/api/students', json={'name': 'Ерлан Қанатов', 'group_name': 'ИТ-21',
                                             'phone': '+7 707 123 45 67', 'email': 'erlan@edu.kz'})
    assert ok.status_code == 201
    sid = ok.get_json()['id']
    rows = teacher.get('/api/students?group=ИТ-21').get_json()
    assert any(r['name'] == 'Ерлан Қанатов' and r['phone'] == '+7 707 123 45 67' for r in rows)
    assert teacher.put(f'/api/students/{sid}', json={'name': 'Ерлан Қанатов', 'group_name': 'ИТ-21',
                                                     'phone': '+7 707 000 00 00', 'email': 'erlan@edu.kz'}).status_code == 200
    assert teacher.delete(f'/api/students/{sid}', json={}).status_code == 200


# ---------- электрондық журнал ----------

def test_journal_grades_total_and_final(teacher):
    subj = _make_subject_and_group(teacher)
    sid = teacher.post('/api/students', json={'name': 'Ерлан Қанатов', 'group_name': 'ИТ-21',
                                              'phone': '+7 707 123 45 67', 'email': 'erlan@edu.kz'}).get_json()['id']
    teacher.put('/api/journal/meta', json={'subject_id': subj, 'group_name': 'ИТ-21', 'lessons': 2, 'hours': 4})
    c1 = teacher.post('/api/journal/columns', json={'subject_id': subj, 'group_name': 'ИТ-21', 'date': '2026-12-01'}).get_json()['id']
    c2 = teacher.post('/api/journal/columns', json={'subject_id': subj, 'group_name': 'ИТ-21', 'date': '2026-12-08'}).get_json()['id']
    assert teacher.post('/api/journal/columns', json={'subject_id': subj, 'group_name': 'ИТ-21', 'date': '2026-12-01'}).status_code == 400
    assert teacher.put('/api/grades', json={'student_id': sid, 'column_id': c1, 'value': '88'}).status_code == 200
    assert teacher.put('/api/grades', json={'student_id': sid, 'column_id': c2, 'value': 'НБ'}).status_code == 200
    assert teacher.put('/api/grades', json={'student_id': sid, 'column_id': c2, 'value': '150'}).status_code == 400
    assert teacher.put('/api/grades', json={'student_id': sid, 'column_id': c2, 'value': 'abc'}).status_code == 400
    row = teacher.get(f'/api/journal?subject_id={subj}&group=ИТ-21').get_json()['rows'][0]
    assert row['total'] == 88
    assert row['final'] == 22  # 88 / 4 сағат
    assert teacher.put('/api/grades', json={'student_id': sid, 'column_id': c1, 'value': ''}).status_code == 200


def test_grade_for_student_of_other_group_is_404(teacher):
    subj = _make_subject_and_group(teacher, group='ИТ-21')
    teacher.post('/api/groups', json={'name': 'ЭК-21'})
    sid = teacher.post('/api/students', json={'name': 'Дана Жақсылықова', 'group_name': 'ЭК-21',
                                              'phone': '+7 707 123 45 67', 'email': 'd@edu.kz'}).get_json()['id']
    col = teacher.post('/api/journal/columns', json={'subject_id': subj, 'group_name': 'ИТ-21', 'date': '2026-12-01'}).get_json()['id']
    assert teacher.put('/api/grades', json={'student_id': sid, 'column_id': col, 'value': '70'}).status_code == 404


# ---------- қатысу ----------

def test_attendance_save_and_read(teacher):
    _make_subject_and_group(teacher)
    sid = teacher.post('/api/students', json={'name': 'Ерлан Қанатов', 'group_name': 'ИТ-21',
                                              'phone': '+7 707 123 45 67', 'email': 'erlan@edu.kz'}).get_json()['id']
    r = teacher.put('/api/attendance', json={'date': '2026-12-01',
                                             'records': [{'student_id': sid, 'status': 'late'}]})
    assert r.status_code == 200
    rows = teacher.get('/api/attendance?date=2026-12-01&group=ИТ-21').get_json()
    assert any(x['student_id'] == sid and x['status'] == 'late' for x in rows['rows'])


# ---------- сабақ кестесі ----------

def test_teacher_sees_only_own_schedule(admin):
    subj = _make_subject_and_group(admin)
    register(admin, 'teacher1', 'Берік Сапаров', 'Математика')
    _logged(admin, 'admin1')
    lid = admin.post('/api/schedule', json={'subject_id': subj, 'group_name': 'ИТ-21', 'day_of_week': 1,
                                            'start_time': '09:00', 'end_time': '10:30', 'room': '202'}).get_json()['id']
    _logged(admin, 'teacher1')
    assert all(x['teacher_name'] != 'Айгүл Серікова' for x in admin.get('/api/schedule').get_json())
    assert admin.delete(f'/api/schedule/{lid}', json={}).status_code == 403


# ---------- есептер және құпиясөз ----------

def test_reports_and_csv_export(teacher):
    r = teacher.get('/api/reports')
    assert r.status_code == 200 and 'rows' in r.get_json()
    csv = teacher.get('/api/reports/export/grades')
    assert csv.status_code == 200 and csv.data.startswith('\ufeff'.encode('utf-8'))


def test_change_password_requires_old_password(teacher):
    assert teacher.put('/api/me/password', json={'old_password': 'wrong', 'new_password': 'newsecret1'}).status_code == 400
    assert teacher.put('/api/me/password', json={'old_password': 'secret12', 'new_password': 'newsecret1'}).status_code == 200
    teacher.post('/api/logout', json={})
    assert login(teacher, 'teacher1', 'newsecret1').status_code == 200
