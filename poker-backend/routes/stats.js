const express = require('express');
const verifyToken = require('../middleware/authMiddleware');
const { getStats, listHands, getWeeklyLeaderboard } = require('../game/handHistory');
const { getTournamentStats } = require('../game/tournamentStore');
const { listBadges } = require('../game/badges');
const { listChipLog } = require('../game/chipLog');

const router = express.Router();

const currencyFrom = (req) => ['tournament', 'sitgo'].includes(req.query.type) ? req.query.type : 'normal';

// 📊 Kendi istatistiklerim
router.get('/me', verifyToken, async (req, res) => {
    try {
        const currency = currencyFrom(req);
        const stats = await getStats(req.user.id, currency);
        if (currency === 'sitgo') stats.tournaments = await getTournamentStats(req.user.id);
        res.status(200).json(stats);
    } catch (error) {
        console.error('İstatistik Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 📜 Oynadığım eller (yeniden eskiye; ?before=<el id> ile sonraki sayfa)
router.get('/hands', verifyToken, async (req, res) => {
    try {
        const before = Number(req.query.before);
        res.status(200).json(await listHands(
            req.user.id, currencyFrom(req), Number.isSafeInteger(before) && before > 0 ? before : null
        ));
    } catch (error) {
        console.error('El Geçmişi Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 📜 Çip hareketlerim (?before=<kayıt id> ile sonraki sayfa)
router.get('/chips', verifyToken, async (req, res) => {
    try {
        const before = Number(req.query.before);
        const currency = req.query.type === 'tournament' ? 'tournamentChips' : 'chips';
        res.status(200).json(await listChipLog(req.user.id, currency, Number.isSafeInteger(before) && before > 0 ? before : null));
    } catch (error) {
        console.error('Çip Hareketleri Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🎖️ Rozetlerim (kazanılmayanlar dahil)
router.get('/badges', verifyToken, async (req, res) => {
    try {
        res.status(200).json(await listBadges(req.user.id));
    } catch (error) {
        console.error('Rozet Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 📅 Haftalık lider tablosu: nakit masalardaki kâr/zarar
router.get('/weekly', verifyToken, async (req, res) => {
    try {
        res.status(200).json(await getWeeklyLeaderboard(req.query.type === 'tournament' ? 'tournament' : 'normal'));
    } catch (error) {
        console.error('Haftalık Tablo Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

module.exports = router;
