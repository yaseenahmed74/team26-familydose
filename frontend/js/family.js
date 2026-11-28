// Family & Member Management pages (owner: Yaseen Ahmed)
// Calls: POST /api/families, POST /api/invites/accept, GET /api/families/{id}/overview,
//        POST /api/families/{id}/members, PUT|DELETE /api/members/{id},
//        POST /api/families/{id}/invites, GET /api/families/{id}/people,
//        PUT /api/families/{id}/caregivers/{userId}/access
const FamilyView = {
  editingId: null,

  init() {
    App.pages.family = this;
    this.initSetup();

    document.getElementById('member-add').addEventListener('click', () => this.openMemberForm());
    // Search by name (waits 300 ms after the last key, then asks the API)
    let searchTimer;
    document.getElementById('member-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => this.show(), 300);
    });
    document.getElementById('member-cancel').addEventListener('click', () => this.closeMemberForm());
    document.getElementById('member-form').addEventListener('submit', (event) => {
      event.preventDefault();
      this.saveMember(event.target);
    });

    const role = document.getElementById('invite-role');
    role.addEventListener('change', () => {
      document.getElementById('invite-member-field').hidden = role.value !== 'member';
    });
    document.getElementById('invite-form').addEventListener('submit', (event) => {
      event.preventDefault();
      this.createInvite(event.target);
    });
  },

  // ---------- no family yet ----------
  initSetup() {
    const tzSelect = document.getElementById('family-tz');
    const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['Africa/Cairo', 'UTC'];
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    tzSelect.replaceChildren(...zones.map((z) => el('option', { value: z, text: z.replace(/_/g, ' ') })));
    tzSelect.value = zones.includes(browserTz) ? browserTz : 'Africa/Cairo';

    document.getElementById('create-family-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      const name = document.getElementById('family-name').value.trim();
      if (name.length < 2) return formMessage(form, 'Please enter a family name.', 'error');
      await submitting(form, async () => {
        await apiRequest('/families', {
          method: 'POST',
          body: { name, timeZone: tzSelect.value, includeMe: document.getElementById('family-include-me').checked }
        });
        form.reset();
        toast('Family created. Add the people whose medicines you manage.');
        location.hash = 'family';
        await App.start();
      });
    });

    document.getElementById('join-family-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      const code = document.getElementById('invite-code').value.trim().toUpperCase();
      if (code.length < 8) return formMessage(form, 'Please enter the full code, e.g. FD-7K2Q-9XMW.', 'error');
      await submitting(form, async () => {
        await apiRequest('/invites/accept', { method: 'POST', body: { code } });
        form.reset();
        toast('Welcome to the family!');
        await App.start();
      });
    });
  },

  // ---------- family page ----------
  async show() {
    const list = document.getElementById('member-list');
    try {
      const overview = await App.refreshMembers();
      document.getElementById('family-title').textContent = overview.family.name;
      document.getElementById('family-sub').textContent =
        `Time zone: ${overview.family.timeZone.replace(/_/g, ' ')} · You are the ${overview.role}`;
      const search = document.getElementById('member-search').value.trim();
      if (search) {
        const found = await apiRequest(`/families/${App.membership.familyId}/overview?search=${encodeURIComponent(search)}`);
        this.renderMembers(found.members, search);
      } else {
        this.renderMembers(overview.members);
      }
      if (App.isAdmin) await this.loadPeople();
    } catch (error) {
      list.replaceChildren(el('p', { class: 'form-message error', text: error.message }));
    }
  },

  renderMembers(members, search = '') {
    const list = document.getElementById('member-list');
    if (!members.length && search) {
      list.replaceChildren(el('div', { class: 'card empty' }, el('strong', { text: `No member matches "${search}"` }), 'Try another name.'));
      return;
    }
    if (!members.length) {
      list.replaceChildren(el('div', { class: 'card empty' },
        el('strong', { text: 'No members yet' }),
        App.isAdmin ? 'Add the first person whose medicines you look after.' : 'Ask the family admin to give you access.'));
      return;
    }
    list.replaceChildren(...members.map((m) => {
      const pct = m.today.total ? Math.round((m.today.taken / m.today.total) * 100) : 0;
      const bar = el('div', { class: 'bar' }, el('div'));
      bar.firstChild.style.width = `${pct}%`;
      return el('article', { class: 'card member-card' },
        el('h3', { text: m.fullName + (m.isMe ? ' (you)' : '') }),
        el('p', { class: 'muted', text: [m.relation, m.dateOfBirth ? `born ${fmt.birthDate(m.dateOfBirth)}` : null].filter(Boolean).join(' · ') || ' ' }),
        el('p', {}, `${m.activeMedications} active medicine${m.activeMedications === 1 ? '' : 's'}`),
        el('p', { class: 'muted' }, m.today.total ? `Today: ${m.today.taken} of ${m.today.total} doses taken` : 'No doses today'),
        bar,
        el('div', { class: 'row' },
          el('button', { class: 'btn-ghost btn-small', type: 'button', text: 'Medicines', onclick: () => App.goTo('medicines', { memberId: m.id }) }),
          App.isAdmin && el('button', { class: 'btn-ghost btn-small', type: 'button', text: 'Edit', onclick: () => this.openMemberForm(m) }),
          App.isAdmin && this.deleteButton(m))
      );
    }));
  },

  // Two-step delete: first click asks, second click deletes (no pop-up dialog).
  deleteButton(member) {
    const button = el('button', { class: 'btn-ghost btn-small btn-danger', type: 'button', text: 'Delete' });
    let armed = false;
    button.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        button.textContent = 'Delete with all their data?';
        setTimeout(() => { armed = false; button.textContent = 'Delete'; }, 4000);
        return;
      }
      try {
        await apiRequest(`/members/${member.id}`, { method: 'DELETE' });
        toast(`${member.fullName} was removed.`);
        this.show();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    return button;
  },

  openMemberForm(member = null) {
    this.editingId = member?.id || null;
    document.getElementById('member-form-title').textContent = member ? `Edit ${member.fullName}` : 'Add member';
    document.getElementById('member-name').value = member?.fullName || '';
    document.getElementById('member-relation').value = member?.relation || '';
    document.getElementById('member-dob').value = member?.dateOfBirth || '';
    formMessage(document.getElementById('member-form'), '');
    document.getElementById('member-form-card').hidden = false;
    document.getElementById('member-name').focus();
  },

  closeMemberForm() {
    document.getElementById('member-form-card').hidden = true;
    this.editingId = null;
  },

  async saveMember(form) {
    const body = {
      fullName: document.getElementById('member-name').value.trim(),
      relation: document.getElementById('member-relation').value.trim() || null,
      dateOfBirth: document.getElementById('member-dob').value || null
    };
    if (body.fullName.length < 2) return formMessage(form, 'Please enter the full name.', 'error');
    await submitting(form, async () => {
      if (this.editingId) await apiRequest(`/members/${this.editingId}`, { method: 'PUT', body });
      else await apiRequest(`/families/${App.membership.familyId}/members`, { method: 'POST', body });
      toast(this.editingId ? 'Member updated.' : `${body.fullName} was added.`);
      this.closeMemberForm();
      await this.show();
    });
  },

  // ---------- admin: invites and caregiver access ----------
  async createInvite(form) {
    const email = document.getElementById('invite-email').value.trim();
    const role = document.getElementById('invite-role').value;
    const memberId = role === 'member' ? Number(document.getElementById('invite-member').value) : undefined;
    if (!email.includes('@')) return formMessage(form, 'Please enter their email address.', 'error');
    await submitting(form, async () => {
      const invite = await apiRequest(`/families/${App.membership.familyId}/invites`, { method: 'POST', body: { email, role, memberId } });
      const box = document.getElementById('invite-result');
      box.replaceChildren(
        el('p', {}, invite.emailed ? `We emailed this code to ${invite.email}. You can also send it yourself:` : `Send this code to ${invite.email}:`),
        el('p', { class: 'code', text: invite.code }),
        el('p', { class: 'muted', text: `They sign up with ${invite.email}, then choose "Join with an invite code". It works once and expires ${fmt.dateTime(invite.expiresAt)}.` })
      );
      box.hidden = false;
      document.getElementById('invite-email').value = '';
      await this.loadPeople();
    });
  },

  async loadPeople() {
    const list = document.getElementById('people-list');
    const memberSelect = document.getElementById('invite-member');
    const withoutLogin = App.members.filter((m) => !m.hasLogin);
    memberSelect.replaceChildren(...withoutLogin.map((m) => el('option', { value: m.id, text: m.fullName })));
    try {
      const { people, pendingInvites } = await apiRequest(`/families/${App.membership.familyId}/people`);
      list.replaceChildren(
        ...people.map((p) => this.renderPerson(p)),
        ...pendingInvites.map((i) => el('div', { class: 'person' },
          el('div', {}, el('strong', { text: i.email }), el('small', { text: `Invited as ${i.role} · waiting to join` }))))
      );
    } catch (error) {
      list.replaceChildren(el('p', { class: 'form-message error', text: error.message }));
    }
  },

  renderPerson(person) {
    const info = el('div', {}, el('strong', { text: person.displayName }), el('small', { text: `${person.email} · ${person.role}` }));
    if (person.role !== 'caregiver') return el('div', { class: 'person' }, info);

    // Caregiver: tick the members they may manage. All ticked = access to everyone (saved as null).
    const allowed = person.allowedMemberIds;
    const boxes = App.members.map((m) => {
      const input = el('input', { type: 'checkbox', value: m.id });
      input.checked = allowed === null || allowed.includes(m.id);
      return { input, label: el('label', {}, input, m.fullName) };
    });
    const save = el('button', { class: 'btn-ghost btn-small', type: 'button', text: 'Save access' });
    save.addEventListener('click', async () => {
      const chosen = boxes.filter((b) => b.input.checked).map((b) => Number(b.input.value));
      const memberIds = chosen.length === App.members.length ? null : chosen;
      try {
        await apiRequest(`/families/${App.membership.familyId}/caregivers/${person.userId}/access`, { method: 'PUT', body: { memberIds } });
        toast(`Access updated for ${person.displayName}.`);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    return el('div', { class: 'person' },
      el('div', {}, info, el('div', { class: 'access-list' }, boxes.map((b) => b.label))),
      save);
  }
};
