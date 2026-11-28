// Reading a UPI QR code from a photo, so nobody has to know or say a UPI ID.
// Every UPI QR (shops, GPay, PhonePe, Paytm) holds a link like upi://pay?pa=name@bank&pn=Name.
// The phone's BarcodeDetector is used where it exists; otherwise jsQR (public/vendor, Apache-2.0) decodes it.

let jsqrLoading = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  jsqrLoading = jsqrLoading || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/jsQR.js';
    s.onload = () => resolve(window.jsQR);
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return jsqrLoading;
}

async function imageFrom(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function decode(file) {
  const img = await imageFrom(file);
  if ('BarcodeDetector' in window) {
    try {
      const found = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(img);
      if (found.length) return found[0].rawValue;
    } catch { /* fall back to jsQR */ }
  }
  const jsQR = await loadJsQR();
  // Phone photos are large; QR codes decode fine at about 1000 px, and much faster.
  const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' });
  return code ? code.data : null;
}

// Returns { vpa, name } from a UPI QR photo, { error: 'not_upi' } for another QR, or null when no QR was found.
export async function readUpiQr(file) {
  const raw = await decode(file);
  if (!raw) return null;
  if (!/^upi:\/\//i.test(raw)) return { error: 'not_upi' };
  const query = raw.slice(raw.indexOf('?') + 1);
  const params = new URLSearchParams(query);
  const vpa = (params.get('pa') || '').trim();
  if (!/^[\w.-]{2,}@[a-z][\w]{1,}$/i.test(vpa)) return { error: 'not_upi' };
  return { vpa, name: (params.get('pn') || '').trim() || null };
}
