import { handName, stateName } from './handName';

test('el adları Türkçeye çevrilir', () => {
  const cases = {
    'Royal Flush': 'Floş royal',
    'Straight Flush, 10h High': 'Sıralı renk, en yüksek 10',
    "Four of a Kind, 7's": '7 karesi',
    "Full House, A's over 10's": 'Full: üç As, iki 10',
    'Flush, Ks High': 'Renk, en yüksek Papaz',
    'Straight, 5 High': 'Kent, en yüksek 5',
    "Three of a Kind, Q's": 'Kız üçlüsü',
    "Two Pair, J's & 2's": 'İki çift: Vale ve 2',
    "Pair, K's": 'Papaz çifti',
    'A High': 'En yüksek kart As',
    'Çift T': '10 çifti',
    'AK Suited': 'As ve Papaz, aynı renk',
    'T9 Offsuit': '10 ve 9'
  };
  for (const [english, turkish] of Object.entries(cases)) expect(handName(english)).toBe(turkish);
});

test('boş ve tanınmayan değerler bozulmaz', () => {
  expect(handName('')).toBe('');
  expect(handName(undefined)).toBe('');
  expect(handName('Hesaplanıyor...')).toBe('Hesaplanıyor...');
  expect(stateName('pre-flop')).toBe('Flop öncesi');
  expect(stateName('yeni-durum')).toBe('yeni-durum');
});
