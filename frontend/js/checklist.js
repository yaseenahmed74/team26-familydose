// Reminder & Adherence pages (owner: Yazeed Aly): the daily checklist and the history page.
// Calls: GET /api/families/{id}/checklist?date=, PATCH /api/doses/{id}, GET /api/members/{id}/adherence?days=
const STATUS_LABEL = { taken: 'Taken', skipped: 'Skipped', missed: 'Missed', pending: 'To take' };

const ChecklistView = {
  date: null,       // the day shown on the Today page (YYYY-MM-DD), null = today
  today: null,
  days: 7,
  refreshTimer: null,

  init() {
    App.pages.today = { show: () => this.showToday() };
    App.pages.history = { show: () => this.showHistory() };

    document.getElementById('day-prev').addEventListener('click', () => this.moveDay(-1));
    document.getElementById('day-next').addEventListener('click', () => this.moveDay(1));
    document.getElementById('day-input').addEventListener('change', (e) => { if (e.target.value) { this.date = e.target.value; this.loadToday(); } });
    document.getElementById('hist-member').addEventListener('change', () => this.loadHistory());
    for (const button of document.querySelectorAll('.seg')) {
      button.addEventListener('click', () => {
        this.days = Number(button.dataset.days);
        for (const b of document.querySelectorAll('.seg')) b.classList.toggle('active', b === button);
        this.loadHistory();
      });
    }
    // Keep the checklist fresh (other caregivers tick doses too, and doses turn "missed" over time).
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && App.page === 'today' && App.membership) this.loadToday();
    });
  },

  // ---------- Today ----------
  showToday() {
    this.loadToday();
    clearInterval(this.refreshTimer);
    this.refreshTimer = setInterval(() => {
      if (App.page === 'today' && !document.hidden && App.membership) this.loadToday();
    }, 60000);
  },

  moveDay(step) {
    this.date = fmt.addDays(this.date || this.today, step);
    this.loadToday();
  },

  async loadToday() {
    const list = document.getElementById('today-list');
    const query = this.date ? `?date=${this.date}` : '';
    try {
      const data = await apiRequest(`/families/${App.membership.familyId}/checklist${query}`);
      this.today = data.today;
      this.date = data.date;
      document.getElementById('day-input').value = data.date;
      document.getElementById('today-title').textContent = data.date === data.today ? 'Today' : fmt.longDate(data.date);
      document.getElementById('today-sub').textContent = data.date === data.today
        ? `${fmt.longDate(data.date)} · ${data.timeZone.replace(/_/g, ' ')} time`
        : `${data.timeZone.replace(/_/g, ' ')} time`;
      this.renderSummary(data.summary);
      this.renderMembers(data);
    } catch (error) {
      list.replaceChildren(el('p', { class: 'form-message error', text: error.message }));
    }
  },

  renderSummary(s) {
    const box = document.getElementById('today-summary');
    if (!s.total) { box.replaceChildren(); return; }
    const chips = [
      el('span', { class: 'chip', text: `${s.total} dose${s.total === 1 ? '' : 's'}` }),
      el('span', { class: 'chip taken', text: `${s.taken} taken` }),
      s.pending && el('span', { class: 'chip pending', text: `${s.pending} to take` }),
      s.skipped && el('span', { class: 'chip skipped', text: `${s.skipped} skipped` }),
      s.missed && el('span', { class: 'chip missed', text: `${s.missed} missed` })
    ];
    box.replaceChildren(...chips.filter(Boolean));
  },

  renderMembers(data) {
    const list = document.getElementById('today-list');
    if (!data.members.length) {
      const future = data.date > data.today;
      list.replaceChildren(el('div', { class: 'card empty' },
        el('strong', { text: 'No doses on this day' }),
        App.members.length
          ? (future ? 'Nothing is scheduled yet.' : 'Add medicines on the Medicines page and they will appear here.')
          : 'Start on the Family page by adding a member.'));
      return;
    }
    list.replaceChildren(...data.members.map((m) => {
      const taken = m.doses.filter((d) => d.status === 'taken').length;
      return el('section', { class: 'card member-block' },
        el('h2', {}, m.memberName, el('span', { class: 'progress', text: `${taken} of ${m.doses.length} taken` })),
        ...m.doses.map((d) => this.renderDose(d, data)));
    }));
  },

  renderDose(d, data) {
    const actions = el('div', { class: 'dose-actions' });
    if (d.status === 'pending' && d.canConfirmNow) {
      actions.append(
        el('button', { class: 'btn-taken', type: 'button', text: 'Taken', onclick: (e) => this.mark(d, 'taken', e.target) }),
        el('button', { class: 'btn-skip', type: 'button', text: 'Skip', onclick: (e) => this.mark(d, 'skipped', e.target) }));
    } else if (d.status === 'pending') {
      const opens = new Date(new Date(d.scheduledAt).getTime() - 60 * 60000);
      actions.append(el('span', { class: 'chip pending', text: `From ${opens.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: data.timeZone })}` }));
    } else {
      actions.append(el('span', { class: `chip ${d.status}`, text: STATUS_LABEL[d.status] }));
    }
    const who = d.confirmedBy ? ` · ${STATUS_LABEL[d.status].toLowerCase()} by ${d.confirmedBy}` : '';
    return el('div', { class: `dose ${d.status}` },
      el('div', { class: 'dose-time', text: d.time }),
      el('div', {},
        el('div', { class: 'dose-name', text: d.medication.name }),
        el('div', { class: 'dose-meta', text: `${fmt.amount(d.medication.doseAmount, d.medication.unit)}${who}` })),
      actions);
  },

  async mark(dose, status, button) {
    button.disabled = true;
    try {
      const result = await apiRequest(`/doses/${dose.id}`, { method: 'PATCH', body: { status } });
      if (status === 'taken') {
        const s = result.stock;
        toast(s.lowStock
          ? `Taken. Only ${s.stockQty} left (${s.daysLeft} days). Time to refill ${dose.medication.name}!`
          : `Taken. ${s.stockQty} left, enough for ${s.daysLeft} days.`, s.lowStock ? 'error' : 'ok');
      } else {
        toast('Marked as skipped.');
      }
      this.loadToday();
    } catch (error) {
      toast(error.message, 'error');
      this.loadToday();
    }
  },

  // ---------- History ----------
  showHistory() {
    fillMemberSelect(document.getElementById('hist-member'), App.members);
    this.loadHistory();
  },

  async loadHistory() {
    const body = document.getElementById('hist-body');
    const memberId = Number(document.getElementById('hist-member').value);
    if (!memberId) {
      body.replaceChildren(el('div', { class: 'card empty' }, el('strong', { text: 'No members yet' }), 'Add a family member to see their history.'));
      return;
    }
    try {
      const h = await apiRequest(`/members/${memberId}/adherence?days=${this.days}`);
      body.replaceChildren(this.renderHistory(h));
    } catch (error) {
      body.replaceChildren(el('p', { class: 'form-message error', text: error.message }));
    }
  },

  renderHistory(h) {
    const decided = h.totals.taken + h.totals.skipped + h.totals.missed;
    const top = el('div', { class: 'hist-top' },
      el('section', { class: 'card' },
        el('p', { class: 'muted', text: `Taken on time, last ${h.days} days` }),
        el('div', { class: 'big-number', text: h.adherencePercent === null ? '–' : `${h.adherencePercent}%` }),
        el('p', { class: 'muted', text: decided ? `${h.totals.taken} of ${decided} doses` : 'No doses recorded yet' })),
      el('section', { class: 'card' }, this.chart(h)));

    const missed = el('section', { class: 'card' },
      el('h2', { text: 'Missed doses' }),
      h.missed.length
        ? el('div', { class: 'stack-tight' }, h.missed.map((m) => el('div', { class: 'person' },
          el('div', {}, el('strong', { text: m.medication }), el('small', { text: m.localTime })))))
        : el('p', { class: 'muted', text: 'None in this period.' }));
    return el('div', { class: 'stack' }, top, missed);
  },

  // Stacked bar per day: green = taken, brown = skipped, red = missed
  chart(h) {
    const max = Math.max(1, ...h.series.map((d) => d.taken + d.skipped + d.missed + d.pending));
    const chart = el('div', { class: 'chart', role: 'img', 'aria-label': `Doses per day for the last ${h.days} days` });
    for (const d of h.series) {
      const col = el('div', { class: 'col', title: `${fmt.date(d.date)}: ${d.taken} taken, ${d.skipped} skipped, ${d.missed} missed` });
      for (const [key, cls] of [['taken', 'seg-taken'], ['skipped', 'seg-skipped'], ['missed', 'seg-missed']]) {
        if (!d[key]) continue;
        const part = el('div', { class: cls });
        part.style.height = `${(d[key] / max) * 100}%`;
        col.append(part);
      }
      chart.append(col);
    }
    return el('div', {},
      chart,
      el('div', { class: 'chart-labels' }, el('span', { text: fmt.date(h.from) }), el('span', { text: fmt.date(h.to) })),
      el('div', { class: 'legend' },
        el('span', {}, el('i', { class: 'l-taken' }), 'Taken'),
        el('span', {}, el('i', { class: 'l-skipped' }), 'Skipped'),
        el('span', {}, el('i', { class: 'l-missed' }), 'Missed')));
  }
};
