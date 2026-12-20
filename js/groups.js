let groups = [];
let editingGroup = null;
let deletingGroup = null;

async function renderGroups() {
  const search = document.getElementById('searchInput').value.trim().toLowerCase();

  const students = await apiGet('/api/students');
  const filtered = groups.filter(g => g.toLowerCase().includes(search));

  document.getElementById('groupsBody').innerHTML = filtered.length
    ? filtered.map(g => {
        const count = students.filter(s => s.group_name === g).length;
        return `
          <tr>
            <td><strong>${escapeHtml(g)}</strong></td>
            <td>${count}</td>
            <td>
              <button class="btn btn-outline btn-small"
                onclick="editGroup('${encodeURIComponent(g)}')">✏️</button>
              <button class="btn btn-danger btn-small"
                onclick="askDeleteGroup('${encodeURIComponent(g)}')">🗑️</button>
            </td>
          </tr>`;
      }).join('')
    : `<tr><td colspan="3"><div class="empty-state">Топтар табылмады</div></td></tr>`;
}

async function loadGroups() {
  groups = await apiGet('/api/groups');
  await renderGroups();
}

function openGroupModal(name = '') {
  editingGroup = name || null;
  document.getElementById('groupModalTitle').textContent =
    editingGroup ? 'Топты өзгерту' : 'Топ қосу';
  document.getElementById('groupName').value = name;
  openModal('groupModal');
}

async function editGroup(encodedName) {
  openGroupModal(decodeURIComponent(encodedName));
}

async function saveGroup(e) {
  e.preventDefault();
  const name = document.getElementById('groupName').value.trim();

  if (!name) {
    showToast('Топ атауын енгізіңіз', 'error');
    return;
  }

  try {
    if (editingGroup) {
      await apiPut('/api/groups/' + encodeURIComponent(editingGroup), {
        name: name
      });
      showToast('Топ өзгертілді', 'success');
    } else {
      await apiPost('/api/groups', { name });
      showToast('Топ қосылды', 'success');
    }

    closeModal('groupModal');
    await loadGroups();
  } catch (err) {
    notifyError(err);
  }
}

function askDeleteGroup(encodedName) {
  deletingGroup = decodeURIComponent(encodedName);
  openModal('deleteGroupModal');
}

async function confirmDeleteGroup() {
  try {
    await apiDelete('/api/groups/' + encodeURIComponent(deletingGroup));
    closeModal('deleteGroupModal');
    showToast('Топ жойылды', 'success');
    await loadGroups();
  } catch (err) {
    notifyError(err);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const me = await requireAuth(['admin', 'teacher']);
  if (!me) return;

  try {
    await renderShell('groups.html');
    setupMobileMenu();
    await loadGroups();
  } catch (err) {
    notifyError(err);
  }

  document.getElementById('searchInput').addEventListener('input', renderGroups);
  document.getElementById('addGroupBtn').addEventListener('click', () => openGroupModal());
  document.getElementById('groupForm').addEventListener('submit', saveGroup);
  document.getElementById('cancelGroup').addEventListener('click', () => closeModal('groupModal'));
  document.getElementById('cancelGroupDelete').addEventListener('click', () => closeModal('deleteGroupModal'));
  document.getElementById('confirmGroupDelete').addEventListener('click', confirmDeleteGroup);
});