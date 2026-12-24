// 🏆 Sit & Go kuralları (tek masalık elemeli turnuva) — saf hesaplar, durum tutmaz.

// Blind seviyeleri: masanın başlangıç blind'ının katları. Liste biterse her seviyede ikiye katlanır.
const LEVELS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

function levelMultiplier(level) {
    if (level < LEVELS.length) return LEVELS[level];
    return LEVELS[LEVELS.length - 1] * 2 ** (level - LEVELS.length + 1);
}

// Ödüller (1.'den başlayarak). 2-3 kişi: hepsi birinciye; 4-6: %65/%35; 7+: %50/%30/%20.
// Küsurat birinciye kalır, toplam her zaman ödül havuzuna eşittir.
function payouts(entrants, prizePool) {
    const shares = entrants <= 3 ? [100] : entrants <= 6 ? [65, 35] : [50, 30, 20];
    const prizes = shares.map(share => Math.floor(prizePool * share / 100));
    prizes[0] += prizePool - prizes.reduce((a, b) => a + b, 0);
    return prizes;
}

// Aynı elde elenenleri iyiden kötüye sıralar: çipi kalıp çekilen, çipi bitenden öndedir;
// çipi bitenler arasında ele daha çok çiple başlayan öndedir.
function rankEliminated(players) {
    return [...players].sort((a, b) => (b.chips - a.chips) || (b.handStartChips - a.handStartChips));
}

module.exports = { levelMultiplier, payouts, rankEliminated };
