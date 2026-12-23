const express = require('express');
const Table = require('../models/Table');
const verifyToken = require('../middleware/authMiddleware'); // Güvenlik görevlimiz
const verifyAdmin = require('../middleware/adminMiddleware');
const { buildLobbyList } = require('../game/lobbyList');
const { activeTables, getTable, tableKey } = require('../game/tableRegistry');
const { persistTable } = require('../game/bankroll');

const router = express.Router();

// 🟢 YENİ MASA OLUŞTUR (Sadece admin)
router.post('/create', verifyAdmin, async (req, res) => {
    try {
        const { name, maxPlayers, smallBlind, bigBlind, minBuyIn, maxBuyIn, type } = req.body;

        // Mantık kontrolleri (Opsiyonel ama hayat kurtarır)
        // maxBuyIn === 0 → sınırsız (server.js joinTable ile tutarlı), bu durumda min>max kontrolü atlanır.
        if (maxBuyIn > 0 && minBuyIn > maxBuyIn) {
            return res.status(400).json({ message: 'Minimum giriş, maksimum girişten büyük olamaz!' });
        }
        if (smallBlind >= bigBlind) {
            return res.status(400).json({ message: 'Small Blind, Big Blind\'dan küçük olmalıdır!' });
        }

        // Para birimi türü: yalnızca 'normal' veya 'tournament'; geçersizse 'normal'.
        const tableType = type === 'tournament' ? 'tournament' : 'normal';

        // Masayı veritabanına kaydet
        const newTable = await Table.create({
            name,
            maxPlayers,
            smallBlind,
            bigBlind,
            minBuyIn,
            maxBuyIn,
            type: tableType
        });

        res.status(201).json({
            message: 'Masa başarıyla kuruldu!',
            table: newTable
        });
    } catch (error) {
        console.error('Masa Kurma Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🔴 MASA SİL (Sadece admin) — zorla sil + çip iade
// İçinde oturan oyuncu / süren el olsa bile siler: oturanların çipleri kasalarına
// güvenle iade edilir (invariant: User.chips = kasa + masa), masadakiler lobiye atılır.
router.delete('/:id', verifyAdmin, async (req, res) => {
    try {
        const tableId = Number(req.params.id);
        if (!Number.isInteger(tableId) || tableId <= 0) {
            return res.status(400).json({ message: 'Geçersiz masa kimliği.' });
        }

        const dbTable = await Table.findByPk(tableId);
        if (!dbTable) {
            return res.status(404).json({ message: 'Masa bulunamadı.' });
        }

        // 1) Önce DB'den sil: masa artık yeniden belleğe yüklenemez, yarım silme oluşmaz.
        await dbTable.destroy();

        const live = getTable(tableId);
        const io = req.app.get('io');

        if (live) {
            // 2) Oyunu durdur ve kayıttan düş (iade sürerken el ilerlemesin), sonra oturanların
            //    çiplerini iade et. Süren elde pottaki yatırımlar da sahiplerine döner.
            live.destroy();
            activeTables.delete(tableKey(tableId));
            await persistTable(live);

            // 3) Masadakilere haber ver → istemci lobiye yönlensin, sonra odayı boşalt.
            if (io) {
                io.to(`table_${tableId}`).emit('tableClosed', {
                    tableId,
                    message: 'Bu masa bir yönetici tarafından kapatıldı.'
                });
                io.socketsLeave(`table_${tableId}`);
            }
        }

        res.status(200).json({ message: 'Masa silindi.' });
    } catch (error) {
        console.error('Masa Silme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🔵 AÇIK MASALARI LİSTELE (Lobi Ekranı İçin)
router.get('/list', verifyToken, async (req, res) => {
    try {
        // Sadece bekleyen (waiting) veya oynanan tüm masaları getir
        const tables = await Table.findAll();
        res.status(200).json(tables);
    } catch (error) {
        console.error('Masa Listeleme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🟣 CANLI MASA DURUMU (Lobi kartları için: DB masaları + aktif oyun durumu)
// Lobi normalde socket'teki 'getLobbyTables' üzerinden besleniyor; bu route yedek.
router.get('/live', verifyToken, async (req, res) => {
    try {
        res.status(200).json(await buildLobbyList());
    } catch (error) {
        console.error('Canlı Masa Listeleme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

module.exports = router;