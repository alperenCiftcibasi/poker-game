// Kendiliğinden kaybolan bildirimler. alert() gibi sayfayı kilitlemez; oyun ve süre akmaya devam eder.
// Gösterim: components/Toasts.js (App içinde bir kez).

const DURATIONS = { error: 7000, success: 5000, info: 5000 };
const MAX_VISIBLE = 3;

let toasts = [];
let nextId = 1;
const listeners = new Set();
const publish = (next) => { toasts = next; listeners.forEach(fn => fn(toasts)); };

export function dismissToast(id) {
  publish(toasts.filter(t => t.id !== id));
}

// type: 'error' | 'success' | 'info'
export function showToast(message, type = 'info') {
  const id = nextId++;
  // Aynı mesaj üst üste gelirse yığılmaz, süresi yenilenir
  const others = toasts.filter(t => t.message !== message);
  publish([...others, { id, message, type }].slice(-MAX_VISIBLE));
  setTimeout(() => dismissToast(id), DURATIONS[type]);
}

export function subscribeToasts(listener) {
  listeners.add(listener);
  listener(toasts);
  return () => { listeners.delete(listener); };
}
