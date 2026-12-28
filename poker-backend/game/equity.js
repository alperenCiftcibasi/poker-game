// 🎲 All-in kazanma yüzdeleri. pokersolver on binlerce el için yavaş kalır ve oyunu
// dondururdu; burada yalnız elleri karşılaştırmaya yarayan hızlı bir puanlama var.

const RANKS = '23456789TJQKA';
const SUITS = ['hearts', 'diamonds', 'clubs', 'spades'];
const COMEBACK_PERCENT = 20; // şansı buraya düşüp kazanan "Mucize" rozetini alır
const SAMPLES = 10000; // flop öncesi rastgele örnek sayısı (hata payı ~%0,5)

// { suit, rank } → 0..51
const toInt = (card) => RANKS.indexOf(card.rank) * 4 + SUITS.indexOf(card.suit);

// En yüksek kentin üst değeri, yoksa -1 (A, 5'li kentte 1 sayılır)
function straightTop(mask) {
    const bits = (mask << 1) | (mask >> 12);
    for (let top = 12; top >= 3; top--) {
        if (((bits >> (top - 3)) & 31) === 31) return top;
    }
    return -1;
}

const counts = new Uint8Array(13);
const suitMasks = new Uint16Array(4);
const suitCounts = new Uint8Array(4);

// 7 kartın en iyi 5'lisinin puanı; büyük olan kazanır, eşitse berabere.
function score(a, b, board) {
    counts.fill(0); suitMasks.fill(0); suitCounts.fill(0);
    let mask = 0;
    for (let i = 0; i < 7; i++) {
        const card = i === 0 ? a : i === 1 ? b : board[i - 2];
        const rank = card >> 2, suit = card & 3;
        counts[rank]++; suitCounts[suit]++;
        suitMasks[suit] |= 1 << rank;
        mask |= 1 << rank;
    }

    // Tür + öncelik sırasına göre değerler. exclude: zaten kullanılan değerler
    const pack = (type, first, second, kickers, exclude) => {
        let value = type, slots = 5;
        for (const rank of [first, second]) if (rank >= 0) { value = value * 16 + rank; slots--; }
        for (let r = 12; r >= 0 && kickers > 0; r--) {
            if (exclude & (1 << r) || !(mask & (1 << r))) continue;
            value = value * 16 + r; slots--; kickers--;
        }
        return value * 16 ** slots;
    };

    const flush = suitCounts.findIndex(n => n >= 5);
    if (flush >= 0) {
        const top = straightTop(suitMasks[flush]);
        if (top >= 0) return pack(8, top, -1, 0, 0);
    }
    let quad = -1, trip = -1, pair = -1, pair2 = -1;
    for (let r = 12; r >= 0; r--) {
        if (counts[r] === 4) quad = r;
        else if (counts[r] === 3 && trip < 0) trip = r;
        else if (counts[r] >= 2) { if (pair < 0) pair = r; else if (pair2 < 0) pair2 = r; }
    }
    if (quad >= 0) return pack(7, quad, -1, 1, 1 << quad);
    if (trip >= 0 && pair >= 0) return pack(6, trip, pair, 0, 0);
    if (flush >= 0) { mask = suitMasks[flush]; return pack(5, -1, -1, 5, 0); }
    const top = straightTop(mask);
    if (top >= 0) return pack(4, top, -1, 0, 0);
    if (trip >= 0) return pack(3, trip, -1, 2, 1 << trip);
    if (pair2 >= 0) return pack(2, pair, pair2, 1, (1 << pair) | (1 << pair2));
    if (pair >= 0) return pack(1, pair, -1, 3, 1 << pair);
    return pack(0, -1, -1, 5, 0);
}

// Kesin olmayan sonuç %0 ya da %100 görünmesin
function toPercent(share) {
    if (share > 0 && share < 0.01) return 1;
    if (share < 1 && share > 0.99) return 99;
    return Math.round(share * 100);
}

// hands: her oyuncunun 2 kartı; board: açılmış ortak kartlar; dead: herkesin gördüğü diğer kartlar.
// Dönüş: aynı sırayla yüzdeler (beraberlikte pay bölünür).
function calculateEquity(hands, board, dead = []) {
    const holes = hands.map(cards => cards.map(toInt));
    const known = board.map(toInt);
    const used = new Set([...holes.flat(), ...known, ...dead.map(toInt)]);
    const deck = [];
    for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);

    const shares = hands.map(() => 0);
    const scores = hands.map(() => 0);
    const full = [...known, 0, 0, 0, 0, 0].slice(0, 5);
    let total = 0;
    const play = () => {
        let best = -1, winners = 0;
        for (let i = 0; i < holes.length; i++) {
            const s = score(holes[i][0], holes[i][1], full);
            scores[i] = s;
            if (s > best) { best = s; winners = 1; } else if (s === best) winners++;
        }
        for (let i = 0; i < holes.length; i++) if (scores[i] === best) shares[i] += 1 / winners;
        total++;
    };

    const missing = 5 - known.length;
    if (missing <= 2) {
        // Kalan tüm olasılıklar (en çok ~1000): sonuç kesin
        const fill = (slot, from) => {
            if (slot === 5) return play();
            for (let i = from; i < deck.length; i++) { full[slot] = deck[i]; fill(slot + 1, i + 1); }
        };
        fill(known.length, 0);
    } else {
        for (let n = 0; n < SAMPLES; n++) {
            for (let k = 0; k < missing; k++) {
                const j = k + Math.floor(Math.random() * (deck.length - k));
                [deck[k], deck[j]] = [deck[j], deck[k]];
                full[known.length + k] = deck[k];
            }
            play();
        }
    }
    return shares.map(s => toPercent(s / total));
}

module.exports = { COMEBACK_PERCENT, calculateEquity, score, toInt };
