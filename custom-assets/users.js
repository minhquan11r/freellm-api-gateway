const TOKEN_KEY = 'freellmapi_dashboard_token';

// i18n Localization Dictionary
const I18N = {
  vi: {
    title: 'Quản lý Người dùng · FreeLLM API Gateway',
    navBrand: 'FreeLLM API Gateway',
    navBack: 'Quay lại Playground',
    pageTitle: 'Quản lý Người dùng',
    pageDesc: 'Quản lý tài khoản người dùng, phân quyền (Admin / User) và thu hồi phiên đăng nhập tức thì.',
    addUserTitle: 'Thêm Người dùng Mới',
    addUserDesc: 'Tài khoản User chỉ có quyền truy cập Playground; Admin có toàn quyền truy cập tất cả dashboard.',
    lblEmail: 'Địa chỉ Email',
    lblPassword: 'Mật khẩu',
    lblRole: 'Vai trò (Quyền)',
    roleUserOpt: 'User (Chỉ dùng Playground)',
    roleAdminOpt: 'Admin (Toàn quyền)',
    btnAddUser: 'Thêm Người dùng',
    btnAddUserLoading: 'Đang thêm...',
    dirTitle: 'Danh bạ Tài khoản',
    btnRefresh: 'Làm mới',
    thId: 'ID',
    thEmail: 'Email',
    thRole: 'Vai trò',
    thCreated: 'Ngày tạo',
    thActions: 'Thao tác',
    btnDelete: 'Xóa',
    confirmDelete: (email) => `Xác nhận xóa người dùng ${email}? Phiên đăng nhập đang hoạt động sẽ bị thu hồi ngay lập tức.`,
    userDeleted: (email) => `Đã xóa người dùng ${email} thành công.`,
    roleChanged: (id, role) => `Đã đổi quyền tài khoản #${id} thành ${role.toUpperCase()}.`,
    userCreated: (email) => `Đã tạo tài khoản ${email} thành công.`,
    noUsers: 'Chưa có người dùng nào.',
    loading: 'Đang tải danh sách tài khoản...',
    errAuthTitle: (status) => `Yêu cầu xác thực Admin (HTTP ${status})`,
    errAuthDesc: 'Tài khoản hiện tại không có quyền Admin hoặc phiên đăng nhập đã hết hạn.',
    errNoToken: 'Chưa tìm thấy phiên đăng nhập Admin trên trình duyệt này.',
    btnBackHome: 'Về trang chủ Đăng nhập',
    errFetch: (msg) => `Lỗi tải danh sách: ${msg}`
  },
  en: {
    title: 'User Management · FreeLLM API Gateway',
    navBrand: 'FreeLLM API Gateway',
    navBack: 'Back to Playground',
    pageTitle: 'User Management',
    pageDesc: 'Manage user accounts, assign roles (Admin / User), and invalidate sessions instantly.',
    addUserTitle: 'Add New User',
    addUserDesc: 'Standard users are restricted to the Playground only; Admins can access all management dashboards.',
    lblEmail: 'Email Address',
    lblPassword: 'Password',
    lblRole: 'Role',
    roleUserOpt: 'User (Playground Only)',
    roleAdminOpt: 'Admin (Full Access)',
    btnAddUser: 'Add User',
    btnAddUserLoading: 'Adding...',
    dirTitle: 'Accounts Directory',
    btnRefresh: 'Refresh',
    thId: 'ID',
    thEmail: 'Email',
    thRole: 'Role',
    thCreated: 'Created',
    thActions: 'Actions',
    btnDelete: 'Delete',
    confirmDelete: (email) => `Delete user ${email}? Their active session will be revoked immediately.`,
    userDeleted: (email) => `User ${email} deleted successfully.`,
    roleChanged: (id, role) => `Account #${id} role changed to ${role.toUpperCase()}.`,
    userCreated: (email) => `User ${email} created successfully.`,
    noUsers: 'No users found.',
    loading: 'Loading accounts...',
    errAuthTitle: (status) => `Admin Authentication Required (HTTP ${status})`,
    errAuthDesc: 'Current account does not have Admin privileges or session has expired.',
    errNoToken: 'No active Admin session token found in this browser.',
    btnBackHome: 'Back to Sign In',
    errFetch: (msg) => `Failed to load accounts: ${msg}`
  }
};

function getLocale() {
  try {
    const loc = localStorage.getItem('freellmapi.locale') || 
                (navigator.language && navigator.language.startsWith('vi') ? 'vi' : 'en');
    return loc.startsWith('vi') ? 'vi' : 'en';
  } catch (e) {
    return 'vi';
  }
}

const curLocale = getLocale();
const t = I18N[curLocale] || I18N.vi;

function applyI18nStatic() {
  document.title = t.title;
  const brandTitle = document.getElementById('brandTitle');
  if (brandTitle) brandTitle.textContent = t.navBrand;
  const navBackText = document.getElementById('navBackText');
  if (navBackText) navBackText.textContent = t.navBack;
  const pageTitle = document.getElementById('pageTitle');
  if (pageTitle) pageTitle.textContent = t.pageTitle;
  const pageDesc = document.getElementById('pageDesc');
  if (pageDesc) pageDesc.textContent = t.pageDesc;
  const addUserTitle = document.getElementById('addUserTitle');
  if (addUserTitle) addUserTitle.textContent = t.addUserTitle;
  const addUserDesc = document.getElementById('addUserDesc');
  if (addUserDesc) addUserDesc.textContent = t.addUserDesc;
  const lblEmail = document.getElementById('lblEmail');
  if (lblEmail) lblEmail.textContent = t.lblEmail;
  const lblPassword = document.getElementById('lblPassword');
  if (lblPassword) lblPassword.textContent = t.lblPassword;
  const lblRole = document.getElementById('lblRole');
  if (lblRole) lblRole.textContent = t.lblRole;
  
  const roleSelect = document.getElementById('newRole');
  if (roleSelect && roleSelect.options.length >= 2) {
    roleSelect.options[0].textContent = t.roleUserOpt;
    roleSelect.options[1].textContent = t.roleAdminOpt;
  }
  
  const btnSubmit = document.getElementById('btnSubmit');
  if (btnSubmit) btnSubmit.textContent = t.btnAddUser;

  const dirTitle = document.getElementById('dirTitle');
  if (dirTitle) dirTitle.textContent = t.dirTitle;
  const btnRefreshText = document.getElementById('btnRefreshText');
  if (btnRefreshText) btnRefreshText.textContent = t.btnRefresh;

  const thId = document.getElementById('thId');
  if (thId) thId.textContent = t.thId;
  const thEmail = document.getElementById('thEmail');
  if (thEmail) thEmail.textContent = t.thEmail;
  const thRole = document.getElementById('thRole');
  if (thRole) thRole.textContent = t.thRole;
  const thCreated = document.getElementById('thCreated');
  if (thCreated) thCreated.textContent = t.thCreated;
  const thActions = document.getElementById('thActions');
  if (thActions) thActions.textContent = t.thActions;
}

function getCookie(name) {
  const v = document.cookie.match('(^|;) ?' + name + '=([^;]*)(;|$)');
  return v ? v[2] : null;
}

function getAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  let token = localStorage.getItem(TOKEN_KEY) || 
              localStorage.getItem('token') ||
              sessionStorage.getItem(TOKEN_KEY) ||
              getCookie(TOKEN_KEY) ||
              getCookie('freellmapi_session');
  
  if (!token) {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.includes('token') || k.includes('session'))) {
        const val = localStorage.getItem(k);
        if (val && val.length > 20 && !val.startsWith('{')) {
          token = val;
          break;
        }
      }
    }
  }
  
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
  }
  return headers;
}

function showAlert(message, isError) {
  const box = document.getElementById('alertBox');
  if (!box) return;
  box.textContent = message;
  box.className = 'rounded-xl border px-4 py-3 text-xs transition-all ' + 
    (isError ? 'border-destructive/40 bg-destructive/10 text-destructive-foreground block' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 block');
  setTimeout(() => {
    box.className = 'hidden';
  }, 5000);
}

function renderForbidden(status) {
  // Hide form and table cleanly when not admin
  const addUserSection = document.getElementById('addUserSection');
  if (addUserSection) addUserSection.classList.add('hidden');
  const userTableSection = document.getElementById('userTableSection');
  if (userTableSection) userTableSection.classList.add('hidden');

  const forbiddenContainer = document.getElementById('forbiddenContainer');
  if (forbiddenContainer) {
    forbiddenContainer.classList.remove('hidden');
    forbiddenContainer.innerHTML = `
      <div class="rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center max-w-lg mx-auto space-y-4">
        <div class="size-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto text-xl font-bold">!</div>
        <div>
          <h2 class="text-base font-semibold text-destructive">${t.errAuthTitle(status)}</h2>
          <p class="text-xs text-muted-foreground mt-1">${t.errAuthDesc}</p>
        </div>
        <div>
          <a href="/" class="inline-flex items-center justify-center rounded-lg bg-foreground px-4 py-2 text-xs font-medium text-background hover:opacity-90 transition-opacity">
            ${t.btnBackHome}
          </a>
        </div>
      </div>
    `;
  }
}

async function checkAuthStatus() {
  try {
    const res = await fetch('/api/auth/status', { 
      headers: getAuthHeaders(),
      credentials: 'same-origin'
    });
    const data = await res.json();
    if (data && data.authenticated) {
      if (data.role !== 'admin') {
        renderForbidden(403);
        return false;
      }
      const badge = document.getElementById('authStatusBadge');
      const emailText = document.getElementById('currentAdminEmail');
      if (badge && emailText) {
        badge.classList.remove('hidden');
        badge.classList.add('flex');
        emailText.textContent = (data.email || 'Admin') + ' (' + (data.role || 'admin') + ')';
      }
      return true;
    } else {
      renderForbidden(401);
      return false;
    }
  } catch (e) {
    console.warn('Auth status check error:', e);
    return false;
  }
}

async function fetchUsers() {
  const tbody = document.getElementById('userTableBody');
  if (!tbody) return;
  try {
    const headers = getAuthHeaders();
    const res = await fetch('/api/admin/users', { 
      headers,
      credentials: 'same-origin'
    });
    if (res.status === 401 || res.status === 403) {
      renderForbidden(res.status);
      return;
    }

    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Failed to fetch users');

    const users = data.users || [];
    const countSpan = document.getElementById('userCount');
    if (countSpan) countSpan.textContent = users.length;

    if (users.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-muted-foreground text-xs">${t.noUsers}</td></tr>`;
      return;
    }

    tbody.innerHTML = users.map(u => {
      const roleBadge = u.role === 'admin'
        ? '<span class="text-xs text-amber-500 font-normal">admin</span>'
        : '<span class="text-xs text-muted-foreground font-normal">user</span>';
      const createdDate = u.created_at ? new Date(u.created_at).toLocaleString(curLocale === 'vi' ? 'vi-VN' : 'en-US') : '—';

      return `
        <tr class="hover:bg-muted/20 transition-colors">
          <td class="px-5 py-3 font-mono text-muted-foreground">#${u.id}</td>
          <td class="px-5 py-3 font-medium">${u.email}</td>
          <td class="px-5 py-3">${roleBadge}</td>
          <td class="px-5 py-3 text-muted-foreground font-mono text-[11px]">${createdDate}</td>
          <td class="px-5 py-3 text-right">
            <div class="inline-flex items-center gap-2">
              <select 
                data-user-id="${u.id}"
                class="role-select rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-foreground/50 cursor-pointer"
              >
                <option value="user" ${u.role === 'user' ? 'selected' : ''}>User</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
              </select>
              <button 
                type="button" 
                data-delete-id="${u.id}" 
                data-delete-email="${u.email}"
                class="btn-delete-user rounded-md border border-destructive/30 px-2.5 py-1 text-xs font-medium text-destructive-foreground hover:bg-destructive/10 transition-colors cursor-pointer"
              >
                ${t.btnDelete}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    document.querySelectorAll('.role-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        changeRole(e.target.dataset.userId, e.target.value);
      });
    });

    document.querySelectorAll('.btn-delete-user').forEach(btn => {
      btn.addEventListener('click', () => {
        deleteUser(btn.dataset.deleteId, btn.dataset.deleteEmail);
      });
    });

  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-destructive text-xs">${t.errFetch(err.message)}</td></tr>`;
  }
}

async function changeRole(id, newRole) {
  try {
    const res = await fetch(`/api/admin/users/${id}/role`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'same-origin',
      body: JSON.stringify({ role: newRole })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Failed to update role');
    showAlert(t.roleChanged(id, newRole), false);
    fetchUsers();
  } catch (err) {
    showAlert(err.message, true);
  }
}

async function deleteUser(id, email) {
  if (!confirm(t.confirmDelete(email))) return;
  try {
    const res = await fetch(`/api/admin/users/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'same-origin'
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Failed to delete user');
    showAlert(t.userDeleted(email), false);
    fetchUsers();
  } catch (err) {
    showAlert(err.message, true);
  }
}

function syncTheme() {
  try {
    const theme = localStorage.getItem("theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const dark = theme === "dark" || (theme !== "light" && prefersDark);
    if (dark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  } catch (e) {}
}

function alignAddUserButton() {
  const roleSelect = document.getElementById("newRole");
  const submitBtn = document.getElementById("btnSubmit");
  if (!roleSelect || !submitBtn) return;
  submitBtn.style.transform = "none";
  const roleRect = roleSelect.getBoundingClientRect();
  const btnRect = submitBtn.getBoundingClientRect();
  const diffY = roleRect.top - btnRect.top;
  if (Math.abs(diffY) > 0.2) {
    submitBtn.style.transform = "translateY(" + diffY + "px)";
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  syncTheme();
  applyI18nStatic();

  window.addEventListener("storage", (e) => {
    if (e.key === "theme") syncTheme();
    if (e.key === "freellmapi.locale") {
      window.location.reload();
    }
  });

  const form = document.getElementById('addUserForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('newEmail').value.trim();
      const password = document.getElementById('newPassword').value;
      const role = document.getElementById('newRole').value;
      const btn = document.getElementById('btnSubmit');

      btn.disabled = true;
      btn.textContent = t.btnAddUserLoading;

      try {
        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'same-origin',
          body: JSON.stringify({ email, password, role })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || 'Failed to create user');

        showAlert(t.userCreated(email), false);
        document.getElementById('newEmail').value = '';
        document.getElementById('newPassword').value = '';
        fetchUsers();
      } catch (err) {
        showAlert(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = t.btnAddUser;
        alignAddUserButton();
      }
    });
  }

  const btnRefresh = document.getElementById('btnRefresh');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', () => fetchUsers());
  }

  const isAdmin = await checkAuthStatus();
  if (isAdmin) {
    fetchUsers();
  }

  alignAddUserButton();
});

window.addEventListener("load", alignAddUserButton);
window.addEventListener("resize", alignAddUserButton);
setTimeout(alignAddUserButton, 150);
setTimeout(alignAddUserButton, 500);
