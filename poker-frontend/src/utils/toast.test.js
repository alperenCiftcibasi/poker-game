import { showToast, dismissToast, subscribeToasts } from './toast';

beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.runAllTimers(); jest.useRealTimers(); });

test('bildirim görünür, tekrar edilince yığılmaz, süresi dolunca kaybolur', () => {
  let seen = [];
  const stop = subscribeToasts(t => { seen = t; });

  showToast('Sıra sizde değil!', 'error');
  jest.advanceTimersByTime(6000);
  showToast('Sıra sizde değil!', 'error');
  expect(seen.map(t => t.message)).toEqual(['Sıra sizde değil!']);
  jest.advanceTimersByTime(6000); // ilkinin süresi doldu, yenilenen duruyor
  expect(seen).toHaveLength(1);
  jest.advanceTimersByTime(1000);
  expect(seen).toHaveLength(0);

  ['a', 'b', 'c', 'd'].forEach(m => showToast(m));
  expect(seen.map(t => t.message)).toEqual(['b', 'c', 'd']);
  dismissToast(seen[0].id);
  expect(seen.map(t => t.message)).toEqual(['c', 'd']);

  stop();
  showToast('görülmez');
  expect(seen).toHaveLength(2);
});
