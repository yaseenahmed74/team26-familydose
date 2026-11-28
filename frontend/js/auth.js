// Sign in / create account (shared authentication, led by Yaseen Ahmed)
// Calls: POST /api/auth/login, POST /api/auth/register
const AuthView = {
  mode: 'login',
  turnstileToken: null,
  turnstileWidget: null,

  init() {
    const form = document.getElementById('auth-form');
    for (const tab of document.querySelectorAll('[data-auth-tab]')) {
      tab.addEventListener('click', () => this.setMode(tab.dataset.authTab));
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit(form);
    });
    this.setupTurnstile();
  },

  setMode(mode) {
    this.mode = mode;
    for (const tab of document.querySelectorAll('[data-auth-tab]')) tab.classList.toggle('active', tab.dataset.authTab === mode);
    const register = mode === 'register';
    document.getElementById('name-field').hidden = !register;
    document.getElementById('password-hint').hidden = !register;
    document.getElementById('auth-password').autocomplete = register ? 'new-password' : 'current-password';
    document.getElementById('auth-submit').textContent = register ? 'Create account' : 'Sign in';
    formMessage(document.getElementById('auth-form'), '');
  },

  async submit(form) {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const displayName = document.getElementById('auth-name').value.trim();

    // Quick checks in the browser for a friendly message. The API checks everything again.
    if (!email.includes('@')) return formMessage(form, 'Please enter a valid email address.', 'error');
    if (password.length < 8 && this.mode === 'register') return formMessage(form, 'Password must be at least 8 characters.', 'error');
    if (this.mode === 'register' && displayName.length < 2) return formMessage(form, 'Please enter your name.', 'error');
    if (TURNSTILE_SITE_KEY && !this.turnstileToken) return formMessage(form, 'Please complete the "I am human" check.', 'error');

    await submitting(form, async () => {
      const body = { email, password, turnstileToken: this.turnstileToken || undefined };
      if (this.mode === 'register') body.displayName = displayName;
      const result = await apiRequest(`/auth/${this.mode}`, { method: 'POST', body });
      Api.token = result.token;
      form.reset();
      await App.start();
    });
    this.resetTurnstile();
  },

  // Cloudflare Turnstile: only loaded when a site key is set in config.js
  setupTurnstile() {
    if (!TURNSTILE_SITE_KEY) return;
    const box = document.getElementById('turnstile-box');
    box.hidden = false;
    window.onTurnstileLoad = () => {
      this.turnstileWidget = window.turnstile.render(box, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => { this.turnstileToken = token; },
        'expired-callback': () => { this.turnstileToken = null; }
      });
    };
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';
    script.async = true;
    document.head.append(script);
  },

  resetTurnstile() {
    if (this.turnstileWidget !== null && window.turnstile) {
      window.turnstile.reset(this.turnstileWidget);
      this.turnstileToken = null;
    }
  }
};
