// Medication & Refill Management page (owner: Ahmed Yasser)
// Calls: GET /api/medicines/search?q=, GET|POST /api/members/{id}/medications,
//        PUT /api/medications/{id}, PATCH /api/medications/{id}/stop, POST /api/medications/{id}/refills
const MedicinesView = {
  editing: null,       // the medicine being edited, or null when adding
  openfdaId: null,     // set when a suggestion from openFDA is chosen
  searchTimer: null,

  init() {
    App.pages.medicines = this;
    const select = document.getElementById('med-member');
    select.addEventListener('change', () => this.load());
    document.getElementById('med-add').addEventListener('click', () => this.openForm());
    document.getElementById('med-cancel').addEventListener('click', () => this.closeForm());
    document.getElementById('med-add-time').addEventListener('click', () => this.addTimeInput(''));
    document.getElementById('med-form').addEventListener('submit', (event) => {
      event.preventDefault();
      this.save(event.target);
    });

    // openFDA suggestions while typing (waits 350 ms after the last key)
    const name = document.getElementById('med-name');
    name.addEventListener('input', () => {
      this.openfdaId = null;
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.search(name.value), 350);
    });
    name.addEventListener('blur', () => setTimeout(() => { document.getElementById('med-suggestions').hidden = true; }, 200));
  },

  show({ memberId } = {}) {
    const select = document.getElementById('med-member');
    fillMemberSelect(select, App.members);
    if (memberId) select.value = String(memberId);
    document.getElementById('med-add').hidden = !App.canEdit || !App.members.length;
    this.closeForm();
    this.load();
  },

  memberId() {
    return Number(document.getElementById('med-member').value);
  },

  async load() {
    const list = document.getElementById('med-list');
    if (!App.members.length) {
      list.replaceChildren(el('div', { class: 'card empty' }, el('strong', { text: 'No members yet' }), 'Add a family member first, then add their medicines.'));
      return;
    }
    try {
      const meds = await apiRequest(`/members/${this.memberId()}/medications`);
      if (!meds.length) {
        list.replaceChildren(el('div', { class: 'card empty' }, el('strong', { text: 'No medicines yet' }),
          App.canEdit ? 'Use "Add medicine" to create the first schedule.' : 'Nothing has been added for you yet.'));
        return;
      }
      list.replaceChildren(...meds.map((m) => this.renderMedicine(m)));
    } catch (error) {
      list.replaceChildren(el('p', { class: 'form-message error', text: error.message }));
    }
  },

  renderMedicine(m) {
    const statusChip = m.status === 'active'
      ? (m.lowStock ? el('span', { class: 'chip low', text: `Low stock · refill by ${fmt.date(m.runOutDate)}` }) : el('span', { class: 'chip taken', text: 'Active' }))
      : el('span', { class: 'chip skipped', text: m.status === 'stopped' ? 'Stopped' : 'Finished' });

    const facts = el('div', { class: 'med-facts' },
      this.fact('Dose', `${fmt.amount(m.doseAmount, m.unit)} at ${m.times.join(', ')}`),
      this.fact('Course', m.endDate ? `${fmt.date(m.startDate)} to ${fmt.date(m.endDate)}` : `Since ${fmt.date(m.startDate)} · ongoing`),
      this.fact('Stock', `${fmt.amount(m.stockQty, m.unit)}`),
      this.fact('Lasts', m.status === 'active' ? `${m.daysLeft} day${m.daysLeft === 1 ? '' : 's'} · until ${fmt.date(m.runOutDate)}` : '-'));

    const actions = el('div', { class: 'row' });
    if (App.canEdit && m.status === 'active') {
      const refill = el('form', { class: 'refill-form' },
        el('input', { type: 'number', min: '1', max: '5000', step: '1', placeholder: 'Quantity', 'aria-label': 'Refill quantity', required: true }),
        el('button', { class: 'btn btn-small', type: 'submit', text: 'Record refill' }));
      refill.addEventListener('submit', (event) => { event.preventDefault(); this.refill(m, refill); });
      actions.append(
        el('button', { class: 'btn-ghost btn-small', type: 'button', text: 'Edit', onclick: () => this.openForm(m) }),
        this.stopButton(m),
        refill);
    }
    return el('article', { class: `card med-card ${m.status}` },
      el('div', { class: 'med-head' }, el('div', {}, el('h2', { text: m.name })), statusChip),
      facts, actions);
  },

  fact(label, value) {
    return el('div', { class: 'fact' }, el('span', { text: label }), el('strong', { text: value }));
  },

  stopButton(m) {
    const button = el('button', { class: 'btn-ghost btn-small btn-danger', type: 'button', text: 'Stop' });
    let armed = false;
    button.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        button.textContent = 'Stop for good?';
        setTimeout(() => { armed = false; button.textContent = 'Stop'; }, 4000);
        return;
      }
      try {
        await apiRequest(`/medications/${m.id}/stop`, { method: 'PATCH' });
        toast(`${m.name} was stopped. Future doses were removed from the checklist.`);
        this.load();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    return button;
  },

  async refill(m, form) {
    const quantity = Number(form.querySelector('input').value);
    if (!quantity || quantity <= 0) return toast('Enter how many were added.', 'error');
    try {
      const result = await apiRequest(`/medications/${m.id}/refills`, { method: 'POST', body: { quantity } });
      toast(`Refill saved. ${m.name} now lasts ${result.medication.daysLeft} days.`);
      this.load();
    } catch (error) {
      toast(error.message, 'error');
    }
  },

  // ---------- add / edit form ----------
  openForm(m = null) {
    this.editing = m;
    this.openfdaId = m?.openfdaId || null;
    const form = document.getElementById('med-form');
    form.reset();
    formMessage(form, '');
    document.getElementById('med-form-title').textContent = m ? `Edit ${m.name}` : `Add medicine for ${document.getElementById('med-member').selectedOptions[0]?.textContent || ''}`;
    document.getElementById('med-name').value = m?.name || '';
    document.getElementById('med-dose').value = m?.doseAmount ?? 1;
    document.getElementById('med-unit').value = m?.unit || 'tablet';
    document.getElementById('med-stock').value = m?.stockQty ?? 0;
    document.getElementById('med-stock').disabled = Boolean(m); // stock only changes through refills and doses
    document.getElementById('med-start').value = m?.startDate || new Intl.DateTimeFormat('en-CA', { timeZone: App.membership.timeZone }).format(new Date());
    document.getElementById('med-duration').value = m?.durationDays || '';
    document.getElementById('med-times').replaceChildren();
    for (const t of m?.times || ['08:00']) this.addTimeInput(t);
    document.getElementById('med-form-card').hidden = false;
    document.getElementById('med-name').focus();
  },

  closeForm() {
    document.getElementById('med-form-card').hidden = true;
    document.getElementById('med-suggestions').hidden = true;
    this.editing = null;
  },

  addTimeInput(value) {
    const box = document.getElementById('med-times');
    if (box.children.length >= 6) return toast('A medicine can have at most 6 dose times a day.', 'error');
    const input = el('input', { type: 'time', value, required: true, 'aria-label': 'Dose time' });
    const chip = el('div', { class: 'time-chip' }, input,
      el('button', { class: 'btn-ghost btn-small', type: 'button', 'aria-label': 'Remove time', text: '×', onclick: () => {
        if (box.children.length > 1) chip.remove();
      } }));
    box.append(chip);
  },

  async search(text) {
    const list = document.getElementById('med-suggestions');
    if (text.trim().length < 2) { list.hidden = true; return; }
    try {
      const { results } = await apiRequest(`/medicines/search?q=${encodeURIComponent(text.trim())}`);
      if (!results.length) { list.hidden = true; return; }
      list.replaceChildren(...results.map((r) => el('li', {},
        el('button', { type: 'button', onclick: () => {
          document.getElementById('med-name').value = r.name;
          this.openfdaId = r.openfdaId;
          list.hidden = true;
        } }, r.name, el('small', { text: [r.genericName, r.purpose].filter(Boolean).join(' · ') })))));
      list.hidden = false;
    } catch (error) {
      list.hidden = true;
      // openFDA is down or slow: the user can still type the name (that is why it's only a suggestion)
      if (error.status === 502) formMessage(document.getElementById('med-form'), error.message, '');
    }
  },

  async save(form) {
    const times = [...document.querySelectorAll('#med-times input')].map((i) => i.value).filter(Boolean);
    const duration = document.getElementById('med-duration').value;
    const body = {
      name: document.getElementById('med-name').value.trim(),
      openfdaId: this.openfdaId,
      doseAmount: Number(document.getElementById('med-dose').value),
      unit: document.getElementById('med-unit').value,
      times,
      startDate: document.getElementById('med-start').value,
      durationDays: duration ? Number(duration) : null
    };
    if (!this.editing) body.stockQty = Number(document.getElementById('med-stock').value || 0);
    if (body.name.length < 2) return formMessage(form, 'Please enter the medicine name.', 'error');
    if (!times.length) return formMessage(form, 'Add at least one dose time.', 'error');

    await submitting(form, async () => {
      if (this.editing) await apiRequest(`/medications/${this.editing.id}`, { method: 'PUT', body });
      else await apiRequest(`/members/${this.memberId()}/medications`, { method: 'POST', body });
      toast(this.editing ? 'Schedule updated.' : `${body.name} was added to the schedule.`);
      this.closeForm();
      this.load();
    });
  }
};
