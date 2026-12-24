const cron = require('node-cron');
const { Op } = require('sequelize');
const User = require('../models/User');
const SystemState = require('../models/SystemState');
const { activeTables } = require('../game/tableRegistry');
const { topUpTo } = require('../game/bankroll');
const { pruneHands } = require('../game/handHistory');

const MIN_CHIPS = 3000;
const TIMEZONE = 'Europe/Istanbul';
const LAST_REFILL_KEY = 'lastChipRefillDay';

// Türkiye saatine göre gün: "2026-12-23"
const dayKey = (date) => new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
}).format(date);

let running = false;

// Bugünün yenilemesi yapılmadıysa yapar. Son yapılan gün DB'de tutulur; sunucu gece yarısı
// uykudaysa (Render free) uyandığında kaçırdığı yenilemeyi tamamlar, günde birden fazla yapmaz.
async function runDailyRefill(now = new Date()) {
    if (running) return false;
    running = true;
    try {
        const today = dayKey(now);
        const last = await SystemState.findByPk(LAST_REFILL_KEY);
        if (last && last.value === today) return false;

        // Masada oturanların güncel bakiyesi bellekte; DB'deki değerleri eski olabilir → onları da kontrol et.
        const low = await User.findAll({ attributes: ['id'], where: { chips: { [Op.lt]: MIN_CHIPS } } });
        const ids = new Set(low.map(u => u.id));
        for (const table of activeTables.values()) table.players.forEach(p => ids.add(p.id));

        let count = 0;
        for (const id of ids) {
            if (await topUpTo(id, 'chips', MIN_CHIPS) > 0) count++;
        }
        await SystemState.upsert({ key: LAST_REFILL_KEY, value: today });
        console.log(`✅ Günlük çip yenileme (${today}): ${count} oyuncu ${MIN_CHIPS} çipe tamamlandı.`);
        return true;
    } finally {
        running = false;
    }
}

const startCronJobs = () => {
    const run = async () => {
        try {
            const isNewDay = await runDailyRefill();
            if (isNewDay) await pruneHands(); // eski el ayrıntılarını günde bir temizle
        } catch (error) {
            console.error('❌ Günlük bakım hatası:', error);
        }
    };
    run(); // açılışta: uykuda kaçırılan gece yenilemesi
    // Saat başı kontrol: 00:00'da yenileme yapılır; o an DB'ye ulaşılamazsa sonraki saat tekrar denenir.
    cron.schedule('0 * * * *', run, { timezone: TIMEZONE });
};

module.exports = startCronJobs;
module.exports.runDailyRefill = runDailyRefill;
