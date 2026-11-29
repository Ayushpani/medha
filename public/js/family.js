// Family view: read-only, in the elder's app language, refreshed every 10 seconds.
// It shows medicines, today's doses, upcoming plans and alerts. Never memories or private things.

import { t, setLang, formatWhen } from './i18n.js';
import { $, el, applyI18n } from './ui.js';

const params = new URLSearchParams(location.search);
const code = (params.get('code') || '').toUpperCase();
setLang(params.get('lang') || 'hi');

const STATUS = { taken: 'status_taken', due: 'status_due', missed: 'status_missed', skipped: 'status_skipped', snoozed: 'status_snoozed' };

function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function render(data) {
  if (data.appLang && !params.get('lang')) setLang(data.appLang);
  applyI18n();
  $('title').textContent = data.name ? t('fam_title', { name: data.name }) : t('fam_title_plain');
  $('dosesLabel').textContent = t('fam_doses');
  $('eventsLabel').textContent = t('fam_events');
  $('privateNote').textContent = t('fam_private_note');

  const log = (data.log && data.log[todayKey()]) || {};
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const doses = [];
  for (const m of data.meds || []) {
    if (!m.active) continue;
    for (const time of m.times) {
      const [h, min] = time.split(':').map(Number);
      const due = new Date(); due.setHours(h, min, 0, 0);
      if (m.startDate === todayKey() && due.getTime() < m.createdAt) continue;
      const entry = log[m.id + '|' + time];
      let status = entry ? entry.status : 'pending';
      if (status === 'pending' && time <= hhmm) status = due.getTime() < Date.now() - 30 * 60_000 ? 'missed' : 'due';
      doses.push({ m, time, status });
    }
  }
  doses.sort((a, b) => a.time.localeCompare(b.time));

  const list = $('doses');
  list.innerHTML = '';
  if (!doses.length) {
    const active = (data.meds || []).filter((m) => m.active);
    if (!active.length) list.appendChild(el('li', { class: 'row-empty', text: t('fam_no_doses') }));
    for (const m of active) {
      list.appendChild(el('li', { class: 'row' }, [
        el('span', { class: 'row-time', text: m.times.map((x) => x.replace(/^0/, '')).join(', ') }),
        el('div', { class: 'row-main' }, [el('div', { class: 'row-title', text: m.name }), el('div', { class: 'row-sub', text: [m.dose, m.food].filter(Boolean).join(' · ') })]),
      ]));
    }
  }
  for (const d of doses) {
    list.appendChild(el('li', { class: 'row' + (['taken', 'skipped'].includes(d.status) ? ' done' : '') }, [
      el('span', { class: 'row-time', text: d.time.replace(/^0/, '') }),
      el('div', { class: 'row-main' }, [
        el('div', { class: 'row-title', text: d.m.name }),
        el('div', { class: 'row-sub', text: [d.m.dose, d.m.food, d.m.daysLeft == null ? null : d.m.daysLeft === 0 ? t('course_done') : t('days_left', { n: d.m.daysLeft })].filter(Boolean).join(' · ') }),
      ]),
      STATUS[d.status] ? el('span', { class: 'row-status ' + d.status, text: t(STATUS[d.status]) }) : null,
    ]));
  }

  const events = $('events');
  events.innerHTML = '';
  const upcoming = (data.events || []).filter((e) => e.at > Date.now() - 3_600_000);
  if (!upcoming.length) events.appendChild(el('li', { class: 'row-empty', text: t('empty_events') }));
  for (const e of upcoming) {
    events.appendChild(el('li', { class: 'row' }, [
      el('div', { class: 'row-main' }, [el('div', { class: 'row-title', text: e.title }), el('div', { class: 'row-sub', text: formatWhen(new Date(e.at)) })]),
    ]));
  }

  const alerts = data.alerts || [];
  $('alert').hidden = !alerts.length;
  $('alert').textContent = alerts.length ? t('fam_alert', { text: alerts.map((a) => a.text).join('. ') }) : '';

  const ago = Math.round((Date.now() - data.updatedAt) / 60000);
  $('updated').textContent = ago < 1 ? t('fam_updated_now') : t('fam_updated_ago', { n: ago });
}

// ---------- Alerts on this phone ----------
// The server sends a notification here when a dose is skipped or not taken within 30 minutes.
const pushOk = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;

function b64ToBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function turnOnAlerts(silent) {
  const btn = $('alertsBtn');
  const note = $('alertsNote');
  try {
    if (!silent) {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { note.textContent = t('fam_alerts_denied'); return; }
    }
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const keyRes = await fetch('/api/push/key');
    if (!keyRes.ok) { note.textContent = t('fam_alerts_unavailable'); return; }
    const { key } = await keyRes.json();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    const res = await fetch('/api/family/' + code + '/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) });
    if (!res.ok) throw new Error('subscribe failed');
    localStorage.setItem('medha-family-alerts-' + code, '1');
    btn.hidden = true;
    note.textContent = t('fam_alerts_on');
  } catch {
    if (!silent) note.textContent = t('fam_alerts_unavailable');
  }
}

function setupAlerts() {
  const box = $('alertsBox');
  box.hidden = false;
  $('alertsBtn').textContent = t('fam_alerts_btn');
  if (!pushOk || (isIOS && !standalone)) {
    $('alertsBtn').hidden = true;
    $('alertsNote').textContent = isIOS ? t('fam_alerts_ios') : t('fam_alerts_unavailable');
    return;
  }
  $('alertsBtn').addEventListener('click', () => turnOnAlerts(false));
  // Already on: send the subscription again (free servers can forget it after a restart).
  if (Notification.permission === 'granted' && localStorage.getItem('medha-family-alerts-' + code)) turnOnAlerts(true);
}

async function poll() {
  try {
    const res = await fetch('/api/family/' + code);
    if (res.status === 404) { applyI18n(); $('title').textContent = t('fam_title_plain'); $('updated').textContent = t('fam_not_found'); return; }
    if (!res.ok) throw new Error('bad response');
    render(await res.json());
  } catch {
    $('updated').textContent = t('fam_offline');
  }
}

if (/^[A-Z0-9]{6}$/.test(code)) {
  poll().then(() => setupAlerts());
  setInterval(poll, 10_000);
} else {
  applyI18n();
  $('title').textContent = t('fam_title_plain');
  $('codeForm').hidden = false;
  $('codeLabel').textContent = t('fam_code_ph');
  $('codeOpen').textContent = t('fam_open');
  $('codeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const value = $('codeInput').value.trim().toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(value)) location.search = '?code=' + value;
  });
}
