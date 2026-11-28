// Shared: starts the app and switches between screens and pages.
// State that every page needs (who is signed in, their family, the members they can see) lives in App.
const App = {
  user: null,
  membership: null,
  members: [],
  page: 'today',
  pages: {}, // filled by family.js, medications.js and checklist.js

  get isAdmin() { return this.membership?.role === 'admin'; },
  get canEdit() { return ['admin', 'caregiver'].includes(this.membership?.role); },

  showView(name) {
    for (const id of ['view-auth', 'view-setup', 'view-app']) {
      document.getElementById(id).hidden = id !== `view-${name}`;
    }
    document.getElementById('account').hidden = name === 'auth';
  },

  // Called after sign-in, after creating/joining a family, and when the page loads.
  async start() {
    if (!Api.token) return this.showView('auth');
    try {
      const me = await apiRequest('/auth/me');
      this.user = me.user;
      this.membership = me.membership;
    } catch (error) {
      if (error.status === 401) return this.signOut(false);
      this.showView('auth');
      return toast(error.message, 'error');
    }
    this.renderAccount();
    if (!this.membership) return this.showView('setup');

    this.showView('app');
    for (const node of document.querySelectorAll('[data-admin-only]')) node.hidden = !this.isAdmin;
    await this.refreshMembers();
    const fromHash = location.hash.replace('#', '');
    this.goTo(this.pages[fromHash] ? fromHash : 'today');
  },

  // The member list (from the Family service) is shared by the Medicines and History pages.
  async refreshMembers() {
    const overview = await apiRequest(`/families/${this.membership.familyId}/overview`);
    this.members = overview.members;
    return overview;
  },

  goTo(page, options = {}) {
    this.page = page;
    for (const button of document.querySelectorAll('.nav-item')) button.classList.toggle('active', button.dataset.page === page);
    for (const section of document.querySelectorAll('.page')) section.hidden = section.id !== `page-${page}`;
    history.replaceState(null, '', `#${page}`);
    this.pages[page]?.show(options);
  },

  renderAccount() {
    document.getElementById('account-name').textContent = this.user.displayName;
    document.getElementById('account-family').textContent = this.membership
      ? `${this.membership.familyName} · ${this.membership.role}` : '';
    const toggle = document.getElementById('reminders-toggle');
    toggle.textContent = `Email reminders: ${this.user.remindersEnabled ? 'on' : 'off'}`;
    toggle.setAttribute('aria-pressed', String(this.user.remindersEnabled));
  },

  async signOut(callApi = true) {
    if (callApi && Api.token) {
      try { await apiRequest('/auth/logout', { method: 'POST' }); } catch { /* token may already be invalid */ }
    }
    Api.token = null;
    this.user = null;
    this.membership = null;
    this.members = [];
    history.replaceState(null, '', location.pathname);
    this.showView('auth');
  }
};

document.addEventListener('DOMContentLoaded', () => {
  Api.onUnauthorized = () => { App.signOut(false); toast('Your session ended. Please sign in again.', 'error'); };

  for (const button of document.querySelectorAll('.nav-item')) {
    button.addEventListener('click', () => App.goTo(button.dataset.page));
  }
  document.getElementById('logout').addEventListener('click', () => App.signOut());
  document.getElementById('reminders-toggle').addEventListener('click', async () => {
    try {
      const { user } = await apiRequest('/auth/me', { method: 'PATCH', body: { remindersEnabled: !App.user.remindersEnabled } });
      App.user = user;
      App.renderAccount();
      toast(`Email reminders turned ${user.remindersEnabled ? 'on' : 'off'}.`);
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  AuthView.init();
  FamilyView.init();
  MedicinesView.init();
  ChecklistView.init();
  App.start();
});
