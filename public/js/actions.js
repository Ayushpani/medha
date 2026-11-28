// "Kar do": prepare a call, a WhatsApp message or a UPI payment in the right app.
// The elder always makes the final press. Nothing here sends money or messages by itself.

export const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
export const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isPhone = isAndroid || isIOS;

export function telLink(phone) {
  return 'tel:+91' + String(phone).replace(/\D/g, '').slice(-10);
}

export function whatsappLink(phone, text) {
  const num = phone ? '91' + String(phone).replace(/\D/g, '').slice(-10) : '';
  return 'https://wa.me/' + num + '?text=' + encodeURIComponent(text || '');
}

// Standard UPI deep link. Android shows the installed UPI apps to choose from.
export function upiLink({ vpa, name, amount, note }) {
  const params = new URLSearchParams();
  params.set('pa', vpa);
  if (name) params.set('pn', name);
  if (amount) params.set('am', Number(amount).toFixed(2));
  params.set('cu', 'INR');
  if (note) params.set('tn', note.slice(0, 50));
  return 'upi://pay?' + params.toString().replace(/\+/g, '%20');
}

export function openLink(url) {
  if (/^https?:/.test(url)) window.open(url, '_blank', 'noopener');
  else window.location.href = url;
}

export const contactPickerSupported = typeof navigator !== 'undefined' && 'contacts' in navigator && 'ContactsManager' in window;

export async function pickContacts() {
  const list = await navigator.contacts.select(['name', 'tel'], { multiple: true });
  return list.map((c) => ({
    name: (c.name && c.name[0]) || '',
    phone: ((c.tel && c.tel[0]) || '').replace(/\D/g, '').slice(-10),
  })).filter((c) => c.name && c.phone.length === 10);
}
