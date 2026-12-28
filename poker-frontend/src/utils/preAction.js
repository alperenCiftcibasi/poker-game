// ⏩ Ön seçim: sıra gelmeden işaretlenen hamle.
// Seçim { type, key, callAmount } olarak tutulur; type: 'checkFold' | 'check' | 'call'.

// Aynı elin aynı sokağı. Yeni kart açılınca seçim düşer: oyuncu karta bakmadan oynamasın.
export const preActionKey = (handNumber, street) => `${handNumber}:${street}`;

// Seçim hâlâ geçerliyse gönderilecek hamle ('check' | 'fold' | 'call'), değilse null.
// "Check" ve "Call X" yalnız işaretlendiği andaki tutar için geçerlidir; biri artırırsa düşer.
export function resolvePreAction(selection, { key, callAmount }) {
  if (!selection || selection.key !== key) return null;
  if (selection.type === 'checkFold') return callAmount > 0 ? 'fold' : 'check';
  if (selection.callAmount !== callAmount) return null;
  return selection.type;
}
