// Sunucudan gelen el adlarının (pokersolver'ın İngilizce tarifleri) ve masa durumlarının Türkçesi.
// Çeviri yalnız ekranda yapılır: el geçmişi ve rozetler İngilizce tarifle saklanır.

const RANK_NAMES = { A: 'As', K: 'Papaz', Q: 'Kız', J: 'Vale', T: '10' };
const rankName = (rank) => RANK_NAMES[rank] || rank;

const R = '(10|[2-9TJQKA])';
const RULES = [
  [/^Royal Flush$/, () => 'Floş royal'],
  [new RegExp(`^Straight Flush, ${R}[hdcs]? High$`), (a) => `Sıralı renk, en yüksek ${a}`],
  [new RegExp(`^Four of a Kind, ${R}'s$`), (a) => `${a} karesi`],
  [new RegExp(`^Full House, ${R}'s over ${R}'s$`), (a, b) => `Full: üç ${a}, iki ${b}`],
  [new RegExp(`^Flush, ${R}[hdcs]? High$`), (a) => `Renk, en yüksek ${a}`],
  [new RegExp(`^Straight, ${R} High$`), (a) => `Kent, en yüksek ${a}`],
  [new RegExp(`^Three of a Kind, ${R}'s$`), (a) => `${a} üçlüsü`],
  [new RegExp(`^Two Pair, ${R}'s & ${R}'s$`), (a, b) => `İki çift: ${a} ve ${b}`],
  [new RegExp(`^Pair, ${R}'s$`), (a) => `${a} çifti`],
  [new RegExp(`^${R} High$`), (a) => `En yüksek kart ${a}`],
  // Flop öncesi (PokerTable.evaluatePlayerHand)
  [new RegExp(`^Çift ${R}$`), (a) => `${a} çifti`],
  [new RegExp(`^${R}${R} Suited$`), (a, b) => `${a} ve ${b}, aynı renk`],
  [new RegExp(`^${R}${R} Offsuit$`), (a, b) => `${a} ve ${b}`]
];

export function handName(description) {
  if (!description) return '';
  for (const [pattern, format] of RULES) {
    const match = description.match(pattern);
    if (match) return format(...match.slice(1).map(rankName));
  }
  return description; // tanınmayan tarif olduğu gibi görünür
}

const STATE_NAMES = {
  waiting: 'Bekleniyor',
  'pre-flop': 'Flop öncesi',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
  showdown: 'Kart açma',
  finished: 'El bitti'
};
export const stateName = (gameState) => STATE_NAMES[gameState] || gameState;
