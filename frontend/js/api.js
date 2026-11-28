// Shared: every call to the API goes through apiRequest().
// It adds the login token, sends/reads JSON, and turns API errors ({ error: { code, message } })
// into a normal JavaScript Error with .status and .code, so each page can show the message.
const TOKEN_KEY = 'familydose.token';

const Api = {
  get token() {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set token(value) {
    try {
      if (value) localStorage.setItem(TOKEN_KEY, value);
      else localStorage.removeItem(TOKEN_KEY);
    } catch { /* private mode: the user signs in again next time */ }
  },
  onUnauthorized: null // set by app.js: go back to the sign-in screen
};

async function apiRequest(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (Api.token) headers.Authorization = `Bearer ${Api.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(API_BASE_URL + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    const error = new Error('Cannot reach the server. Check your connection and try again.');
    error.status = 0;
    throw error;
  }

  let data = null;
  if ((response.headers.get('content-type') || '').includes('application/json')) data = await response.json();

  if (!response.ok) {
    const error = new Error(data?.error?.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = data?.error?.code;
    if (response.status === 401 && Api.token && typeof Api.onUnauthorized === 'function') Api.onUnauthorized();
    throw error;
  }
  return data;
}
