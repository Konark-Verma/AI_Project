const API_BASE =
    window.location.protocol.startsWith('http') &&
        (window.location.port === '8080' || window.location.port === '')
        ? ''
        : 'http://127.0.0.1:8080';

const TOKEN_KEY = 'tp_auth_token';
const USER_KEY = 'tp_auth_user';

function getAuthToken() {
    return localStorage.getItem(TOKEN_KEY);
}

function getAuthUser() {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}

function setAuthSession(authResponse) {
    if (!authResponse || !authResponse.token) return;
    localStorage.setItem(TOKEN_KEY, authResponse.token);
    if (authResponse.user) {
        localStorage.setItem(USER_KEY, JSON.stringify(authResponse.user));
    }
}

function clearAuthSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
}

function isAuthenticated() {
    return Boolean(getAuthToken());
}

function redirectToLogin() {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = `/login.html?next=${next}`;
}

function requireAuth() {
    if (!isAuthenticated()) {
        redirectToLogin();
        return false;
    }
    return true;
}

function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatApiError(data, fallbackMessage) {
    if (!data) return fallbackMessage;
    if (data.fieldErrors && typeof data.fieldErrors === 'object') {
        const details = Object.entries(data.fieldErrors)
            .map(([field, msg]) => `${field}: ${msg}`)
            .join('; ');
        if (details) return details;
    }
    return data.message || data.error || fallbackMessage;
}

async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }

    const token = getAuthToken();
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers
    });

    if (response.status === 401 && !options.skipAuthRedirect) {
        clearAuthSession();
        redirectToLogin();
        throw new Error('Session expired. Please sign in again.');
    }

    if (response.status === 204) {
        return null;
    }

    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch (e) {
            data = { message: text };
        }
    }

    if (!response.ok) {
        const err = new Error(formatApiError(data, `Request failed (${response.status})`));
        err.status = response.status;
        err.payload = data;
        throw err;
    }

    return data;
}

function renderTopNavAuth(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const user = getAuthUser();
    if (isAuthenticated() && user) {
        container.innerHTML = `
            <span class="nav-user-badge">Hi, ${escapeHtml(user.name || user.email)}</span>
            <button type="button" class="nav-btn nav-btn-outline" id="logout-btn">Sign Out</button>
        `;
        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => {
                clearAuthSession();
                window.location.href = '/index.html';
            });
        }
    } else {
        container.innerHTML = `
            <a class="nav-btn" href="/login.html">Sign In / Register</a>
        `;
    }
}
