// Faza 3.4.4: UI format dd.mm.yyyy; svi postojeći moduli i baza koriste ISO yyyy-mm-dd.
(() => {
  'use strict';
  const IDS = new Set(['dateInput', 'projectTakeoverDateInput', 'quickCompanyExpenseDate',
    'editProjectStart', 'editCompanyExpenseDate', 'homeCompanyExpenseDate']);
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const validISO = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const y = +m[1], mo = +m[2], d = +m[3];
    return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
  };
  const toDisplay = (s) => validISO(s) ? `${s.slice(8,10)}.${s.slice(5,7)}.${s.slice(0,4)}` : s;
  const toISO = (s) => {
    s = String(s || '').trim();
    if (!s) return '';
    if (validISO(s)) return s;
    const m = /^(\d{2})\.(\d{2})\.(\d{4})\.?$/.exec(s);
    if (!m) return '';
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    return validISO(iso) ? iso : '';
  };
  function setup(input) {
    if (!IDS.has(input.id) || input.dataset.a3zDateReady) return;
    const initial = input.getAttribute('value') || nativeValue.get.call(input);
    input.type = 'text';
    input.inputMode = 'numeric';
    input.placeholder = 'dd.mm.yyyy';
    input.maxLength = 10;
    input.autocomplete = 'off';
    input.dataset.a3zDateReady = '1';
    nativeValue.set.call(input, toDisplay(initial));
    // Existing app logic continues reading/writing ISO through .value.
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return toISO(nativeValue.get.call(this)); },
      set(v) { nativeValue.set.call(this, toDisplay(String(v ?? ''))); }
    });
    input.addEventListener('blur', () => {
      const raw = nativeValue.get.call(input).trim();
      if (raw && !toISO(raw)) {
        input.classList.add('invalid');
        input.setCustomValidity('Unesite ispravan datum u formatu dd.mm.yyyy');
      } else {
        input.classList.remove('invalid');
        input.setCustomValidity('');
        if (raw) nativeValue.set.call(input, toDisplay(toISO(raw)));
      }
    });
    input.addEventListener('input', () => input.setCustomValidity(''));
    // Preserve the native date picker as an optional calendar button.
    const picker = document.createElement('input');
    picker.type = 'date';
    picker.tabIndex = -1;
    picker.setAttribute('aria-label', 'Odaberi datum iz kalendara');
    picker.className = 'a3z-native-date-picker';
    picker.addEventListener('change', () => {
      input.value = picker.value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'a3z-date-calendar-btn';
    button.textContent = '▦';
    button.title = 'Odaberi datum iz kalendara';
    button.setAttribute('aria-label', 'Odaberi datum iz kalendara');
    button.addEventListener('click', () => {
      picker.value = input.value;
      try { picker.showPicker(); } catch (_) { picker.focus(); picker.click(); }
    });
    const wrapper = document.createElement('span');
    wrapper.className = 'a3z-date-field';
    input.parentNode.insertBefore(wrapper, input);
    wrapper.append(input, button, picker);
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches?.('input[id]')) setup(root);
    root.querySelectorAll?.('input[id]').forEach(setup);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) scan(node);
  });
  const init = () => { scan(document.body); observer.observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  window.a3zFormatDate = toDisplay;
})();
