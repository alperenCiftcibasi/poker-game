import { preActionKey, resolvePreAction } from './preAction';

const flop = preActionKey(3, 'flop');
const select = (type, callAmount) => ({ type, callAmount, key: flop });

test('Check/Fold: bahis yoksa check, varsa fold', () => {
  expect(resolvePreAction(select('checkFold', 0), { key: flop, callAmount: 0 })).toBe('check');
  expect(resolvePreAction(select('checkFold', 0), { key: flop, callAmount: 50 })).toBe('fold');
});

test('Check ve Call, biri artırınca kendiliğinden düşer', () => {
  expect(resolvePreAction(select('check', 0), { key: flop, callAmount: 0 })).toBe('check');
  expect(resolvePreAction(select('check', 0), { key: flop, callAmount: 50 })).toBe(null);
  expect(resolvePreAction(select('call', 50), { key: flop, callAmount: 50 })).toBe('call');
  expect(resolvePreAction(select('call', 50), { key: flop, callAmount: 150 })).toBe(null);
});

test('Yeni kart veya yeni el açılınca seçim geçersizdir', () => {
  expect(resolvePreAction(select('checkFold', 0), { key: preActionKey(3, 'turn'), callAmount: 0 })).toBe(null);
  expect(resolvePreAction(select('checkFold', 0), { key: preActionKey(4, 'flop'), callAmount: 0 })).toBe(null);
  expect(resolvePreAction(null, { key: flop, callAmount: 0 })).toBe(null);
});
