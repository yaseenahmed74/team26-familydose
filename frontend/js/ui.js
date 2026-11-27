// Shared UI helpers used by every page.
// el() builds elements with textContent (never innerHTML), so names typed by users
// can't run as code in the page (protection against XSS).

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

let toastTimer;
function toast(message, type = 'ok') {
  const box = document.getElementById('toast');
  box.textContent = message;
  box.className = `toast ${type === 'error' ? 'error' : ''}`;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3500);
}

// Shows a message under a form. type: 'error' | 'ok' | ''
function formMessage(form, text, type = '') {
  const p = form.querySelector('.form-message');
  if (!p) return;
  p.textContent = text || '';
  p.className = `form-message ${type}`;
}

// Disables the submit button while a request runs, and shows errors under the form.
async function submitting(form, work) {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  formMessage(form, '');
  try {
    return await work();
  } catch (error) {
    formMessage(form, error.message, 'error');
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}

function fillMemberSelect(select, members, { keep = true } = {}) {
  const previous = select.value;
  select.replaceChildren(...members.map((m) => el('option', { value: m.id, text: m.fullName })));
  if (keep && members.some((m) => String(m.id) === previous)) select.value = previous;
}

const fmt = {
  date(iso) {
    if (!iso) return '';
    const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  },
  birthDate(iso) {
    const d = new Date(`${iso}T12:00:00Z`);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  },
  longDate(iso) {
    const d = new Date(`${iso}T12:00:00Z`);
    return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  },
  dateTime(iso, timeZone) {
    return new Date(iso).toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short', timeZone });
  },
  amount(n, unit) {
    const plural = n === 1 || ['ml', 'mg'].includes(unit) ? unit : `${unit}s`;
    return `${n} ${plural}`;
  },
  addDays(iso, days) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
};
