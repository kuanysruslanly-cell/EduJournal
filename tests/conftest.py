"""Тесттерге арналған бапталым: әр тест үшін бөлек, уақытша SQLite дерекқоры."""
import os
import sys
import tempfile

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)
_TMP = tempfile.mkdtemp(prefix='edujournal_test_')
os.environ['EDUJOURNAL_DB'] = os.path.join(_TMP, 'test.db')
os.environ.setdefault('EDUJOURNAL_SECRET', 'test-secret')

import app as appmod  # noqa: E402


@pytest.fixture()
def client():
    """Жаңа дерекқор мен жаңа клиент. Әр тест тәуелсіз орындалады."""
    if os.path.exists(appmod.DB_PATH):
        os.remove(appmod.DB_PATH)
    appmod.init_db()
    appmod.LOGIN_FAILS.clear()
    appmod.app.config['TESTING'] = True
    with appmod.app.test_client() as c:
        yield c


def register(c, username, full_name='Айгүл Серікова', subject='Информатика', password='secret12'):
    return c.post('/api/register', json={
        'full_name': full_name, 'subject': subject, 'phone': '+7 701 111 22 33',
        'email': f'{username}@edu.kz', 'username': username, 'password': password,
    })


def login(c, username, password='secret12'):
    return c.post('/api/login', json={'username': username, 'password': password})


@pytest.fixture()
def admin(client):
    """Бірінші тіркелген аккаунт — әкімші. Сессия сол күйде қалады."""
    assert register(client, 'admin1').status_code == 201
    return client


@pytest.fixture()
def teacher(client):
    """Екінші тіркелген аккаунт — оқытушы. Әкімші сессиясы ауыстырылады."""
    assert register(client, 'teacher1', 'Берік Сапаров', 'Математика').status_code == 201
    return client
