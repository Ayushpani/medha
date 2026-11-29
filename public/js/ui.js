// Small DOM helpers shared by the app. No framework: the whole UI is a few screens.

import { t, getLang } from './i18n.js';

export const $ = (id) => document.getElementById(id);

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v; // only ever used with our own static SVG strings
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c != null) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return node;
}

export function applyI18n() {
  const lang = getLang();
  document.documentElement.lang = lang === 'hinglish' ? 'hi-Latn' : lang;
  document.body.classList.remove('lang-bn', 'lang-ta');
  if (lang === 'bn' || lang === 'ta') document.body.classList.add('lang-' + lang);
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll('[data-i18n-ph]')) node.placeholder = t(node.dataset.i18nPh);
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', t(node.dataset.i18nLabel));
}

let currentScreen = null;
export function showScreen(name) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'screen-' + name;
  // The bottom tabs show on the main screens; the current one is marked.
  const bar = document.getElementById('tabbar');
  const screen = document.getElementById('screen-' + name);
  if (bar) {
    bar.hidden = !(screen && screen.classList.contains('has-nav'));
    const current = name === 'yaadein' ? (document.body.dataset.yaadeinTab === 'meds' ? 'meds' : 'memories') : name;
    for (const tab of bar.querySelectorAll('.tab[data-go]')) tab.toggleAttribute('aria-current', tab.dataset.go === current);
    for (const tab of bar.querySelectorAll('.tab[aria-current]')) tab.setAttribute('aria-current', 'page');
  }
  if (currentScreen !== name) window.scrollTo(0, 0);
  currentScreen = name;
}
export const screenNow = () => currentScreen;

export const ICONS = {
  lock: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  trash: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  phone: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  pill: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="8" width="17" height="8" rx="4" transform="rotate(-35 12 12)"/><path d="M9.2 7.9l5.6 8.2"/></svg>',
  camera: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  share: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>',
  speaker: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6"/></svg>',
};

// A delete button that needs a second tap, so nothing is lost by a shaky finger.
export function confirmButton(label, onConfirm) {
  const btn = el('button', { type: 'button', class: 'row-btn', 'aria-label': label, html: ICONS.trash });
  let armed = false;
  let timer = null;
  btn.addEventListener('click', () => {
    if (armed) { clearTimeout(timer); onConfirm(); return; }
    armed = true;
    btn.textContent = t('yes') + '?';
    btn.style.borderColor = 'var(--accent)';
    btn.style.color = 'var(--accent)';
    timer = setTimeout(() => { armed = false; btn.innerHTML = ICONS.trash; btn.style.borderColor = ''; btn.style.color = ''; }, 3000);
  });
  return btn;
}
