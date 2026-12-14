// =========================================
// Shared app logic — included on every page
// =========================================

const API_BASE_URL = 'http://localhost:5000/api';

// --- Token helpers ---
function getToken() {
    return localStorage.getItem('token');
}

function setToken(token) {
    localStorage.setItem('token', token);
}

function clearToken() {
    localStorage.removeItem('token');
}

/**
 * Decodes the JWT payload WITHOUT verifying the signature.
 * Safe to do client-side purely for reading role/name for UI purposes —
 * the server still verifies the signature on every real API call.
 */
function getCurrentUser() {
    const token = getToken();
    if (!token) return null;

    try {
        const payload = token.split('.')[1];
        const decoded = JSON.parse(atob(payload));

        // Check expiry — 'exp' is in seconds, Date.now() is in ms
        if (decoded.exp && decoded.exp * 1000 < Date.now()) {
            clearToken();
            return null;
        }

        return decoded; // { id, role, full_name, email, iat, exp }
    } catch (err) {
        clearToken();
        return null;
    }
}

function logout() {
    clearToken();
    window.location.href = 'login.html';
}

/**
 * Redirects to login if there's no valid, unexpired token.
 * Call this at the top of any page that requires authentication.
 * Optionally pass allowedRoles to also restrict by role
 * (e.g. authGuard(['admin', 'staff']) for admin-only pages).
 */
function authGuard(allowedRoles = null) {
    const user = getCurrentUser();

    if (!user) {
        window.location.href = 'login.html';
        return null;
    }

    if (allowedRoles && !allowedRoles.includes(user.role)) {
        alert('You do not have permission to view this page.');
        window.location.href = 'catalog.html';
        return null;
    }

    return user;
}

/**
 * Central fetch wrapper — auto-attaches the Authorization header
 * when a token exists, and throws a readable error on failure
 * so callers can just try/catch instead of checking res.ok everywhere.
 */
async function apiFetch(path, options = {}) {
    const token = getToken();

    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
    };

    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers,
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
        throw new Error(data.message || `Request failed with status ${res.status}`);
    }

    return data;
}

/**
 * Called once per page to do common setup: inject a nav bar showing
 * the logged-in user's name and a logout button, if logged in.
 */
function initPage() {
    const user = getCurrentUser();
    const navUser = document.getElementById('nav-user');

    if (navUser) {
        if (user) {
            navUser.innerHTML = `
                <span class="text-sm">${user.full_name} (${user.role})</span>
                <button onclick="logout()" class="bg-gray-600 hover:bg-gray-700 text-white text-sm rounded-md px-3 py-1.5">Logout</button>
            `;
        } else {
            navUser.innerHTML = `<a href="login.html" class="text-sm text-white hover:underline">Login</a>`;
        }
    }
}

document.addEventListener('DOMContentLoaded', initPage);

// =========================================
// Shared UI helpers — toast notifications + confirm modal
// Every page includes app.js, so these are available everywhere
// without each page needing its own popup markup.
// =========================================

function ensureToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'fixed top-4 right-4 z-[100] flex flex-col gap-2 w-80';
        document.body.appendChild(container);
    }
    return container;
}

/**
 * Shows a small auto-dismissing notification in the top-right corner.
 * type: 'success' | 'error' | 'info'
 */
function showToast(message, type = 'info', duration = 4000) {
    const container = ensureToastContainer();

    const styles = {
        success: 'bg-green-50 border-green-200 text-green-800',
        error: 'bg-red-50 border-red-200 text-red-800',
        info: 'bg-gray-50 border-gray-200 text-gray-800',
    };
    const icons = { success: '✓', error: '✕', info: 'ℹ' };

    const toast = document.createElement('div');
    toast.className = `border rounded-lg px-4 py-3 shadow-md text-sm flex items-start gap-2 ${styles[type] || styles.info} animate-[fadeIn_0.2s_ease-out]`;
    toast.innerHTML = `<span class="font-bold">${icons[type] || icons.info}</span><span class="flex-1">${message}</span>`;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.transition = 'opacity 0.3s ease';
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

/**
 * Promise-based replacement for window.confirm() — styled to match the
 * rest of the app instead of the browser's native popup.
 * Usage: if (await showConfirm('Delete this item?')) { ... }
 */
function showConfirm(message, title = 'Please confirm') {
    return new Promise((resolve) => {
        const existing = document.getElementById('confirm-modal-overlay');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'confirm-modal-overlay';
        overlay.className = 'fixed inset-0 bg-black/40 flex items-center justify-center z-[200]';
        overlay.innerHTML = `
            <div class="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
                <h3 class="text-lg font-semibold text-gray-800 mb-2">${title}</h3>
                <p class="text-sm text-gray-600 mb-5">${message}</p>
                <div class="flex justify-end gap-2">
                    <button id="confirm-cancel" class="bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg px-4 py-2 text-sm">Cancel</button>
                    <button id="confirm-ok" class="bg-red-500 hover:bg-red-600 text-white rounded-lg px-4 py-2 text-sm font-medium">Confirm</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        document.getElementById('confirm-cancel').onclick = () => {
            overlay.remove();
            resolve(false);
        };
        document.getElementById('confirm-ok').onclick = () => {
            overlay.remove();
            resolve(true);
        };
    });
}

/**
 * Toggles the sidebar on mobile. Expects an <aside id="sidebar"> and
 * an overlay <div id="sidebar-overlay"> to already exist in the page.
 */
function toggleMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (!sidebar) return;
    sidebar.classList.toggle('-translate-x-full');
    if (overlay) overlay.classList.toggle('hidden');
}

// Minimal keyframes for toast fade-in, injected once
(function injectToastStyles() {
    const style = document.createElement('style');
    style.textContent = `@keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }`;
    document.head.appendChild(style);
})();
