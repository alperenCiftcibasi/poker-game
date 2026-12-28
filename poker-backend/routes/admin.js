const express = require('express');
const User = require('../models/User');
const { adjustBalance } = require('../game/bankroll');
const { listChipLog, listAllChipLog } = require('../game/chipLog');
const { createBackup, lastBackupAt } = require('../game/backup');
const verifyAdmin = require('../middleware/adminMiddleware');
const { closeSessions } = require('../middleware/session');
const { setPassword, temporaryPassword } = require('../middleware/credentials');

const router = express.Router();

// 🔐 TÜM KULLANICILARI LİSTELE (Sadece Admin)
router.get('/users', verifyAdmin, async (req, res) => {
    try {
        const users = await User.findAll({
            attributes: ['id', 'username', 'chips', 'tournamentChips', 'isAdmin', 'isApproved', 'mustChangePassword', 'createdAt'],
            order: [['createdAt', 'DESC']]
        });
        res.status(200).json(users);
    } catch (error) {
        console.error('Kullanıcı Listeleme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🔑 ŞİFRE SIFIRLA (Sadece Admin): geçici şifre üretir, oyuncunun oturumlarını kapatır.
// Geçici şifre yalnız bu yanıtta görünür; veritabanında hash'i durur.
router.post('/reset-password', verifyAdmin, async (req, res) => {
    try {
        const userId = Number(req.body.userId);
        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(400).json({ message: 'Kullanıcı ID gereklidir.' });
        }
        if (userId === req.user.id) {
            return res.status(400).json({ message: 'Kendi şifrenizi Hesap ekranından değiştirin.' });
        }
        const user = await User.findByPk(userId);
        if (!user) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' });

        const password = temporaryPassword();
        await setPassword(user, password, { temporary: true });
        await user.save();
        closeSessions(req.app.get('io'), userId);

        res.status(200).json({
            message: `${user.username} için geçici şifre oluşturuldu.`,
            temporaryPassword: password
        });
    } catch (error) {
        console.error('Şifre Sıfırlama Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 💰 ÇİP EKLE/ÇIKAR (Sadece Admin)
router.post('/update-chips', verifyAdmin, async (req, res) => {
    try {
        const userId = Number(req.body.userId);
        const { amount } = req.body;

        if (!userId || amount === undefined) {
            return res.status(400).json({ message: 'Kullanıcı ID ve miktar gereklidir.' });
        }
        if (!Number.isInteger(amount)) {
            return res.status(400).json({ message: 'Miktar tam sayı olmalıdır.' });
        }

        // Oyuncu masadaysa kasasına işlenir; el sonu kaydı değişikliği ezmez.
        const result = await adjustBalance(userId, 'chips', amount, req.user.username);
        if (!result.success) {
            return res.status(result.notFound ? 404 : 400).json({ message: result.message });
        }
        const user = await User.findByPk(userId, { attributes: ['id', 'username'] });

        res.status(200).json({
            message: `${user.username} kullanıcısının çipi güncellendi.`,
            user: {
                id: user.id,
                username: user.username,
                chips: result.balance
            }
        });
    } catch (error) {
        console.error('Chip Güncelleme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 💎 TURNUVA ÇİPİ EKLE/ÇIKAR (Sadece Admin)
router.post('/update-tournament-chips', verifyAdmin, async (req, res) => {
    try {
        const userId = Number(req.body.userId);
        const { amount } = req.body;

        if (!userId || amount === undefined) {
            return res.status(400).json({ message: 'Kullanıcı ID ve miktar gereklidir.' });
        }
        if (!Number.isInteger(amount)) {
            return res.status(400).json({ message: 'Miktar tam sayı olmalıdır.' });
        }

        // Oyuncu masadaysa kasasına işlenir; el sonu kaydı değişikliği ezmez.
        const result = await adjustBalance(userId, 'tournamentChips', amount, req.user.username);
        if (!result.success) {
            return res.status(result.notFound ? 404 : 400).json({ message: result.message });
        }
        const user = await User.findByPk(userId, { attributes: ['id', 'username'] });

        res.status(200).json({
            message: `${user.username} kullanıcısının turnuva çipi güncellendi.`,
            user: {
                id: user.id,
                username: user.username,
                tournamentChips: result.balance
            }
        });
    } catch (error) {
        console.error('Turnuva Çipi Güncelleme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🎖️ ADMİN YETKİSİ VER/KALDIR (Sadece Admin)
router.post('/toggle-admin', verifyAdmin, async (req, res) => {
    try {
        const { userId } = req.body;
        
        if (!userId) {
            return res.status(400).json({ message: 'Kullanıcı ID gereklidir.' });
        }
        
        // Kendi yetkisini kaldırmasını engelle
        if (userId === req.user.id) {
            return res.status(400).json({ message: 'Kendi admin yetkisini değiştiremezsiniz.' });
        }
        
        const user = await User.findByPk(userId);
        
        if (!user) {
            return res.status(404).json({ message: 'Kullanıcı bulunamadı.' });
        }
        
        user.isAdmin = !user.isAdmin;
        await user.save();
        
        res.status(200).json({
            message: `${user.username} ${user.isAdmin ? 'admin yapıldı' : 'admin yetkisi kaldırıldı'}.`,
            user: {
                id: user.id,
                username: user.username,
                isAdmin: user.isAdmin
            }
        });
    } catch (error) {
        console.error('Admin Yetkisi Değiştirme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 🗑️ KULLANICI SİL (Sadece Admin)
router.delete('/user/:id', verifyAdmin, async (req, res) => {
    try {
        const userId = parseInt(req.params.id);
        
        // Kendi hesabını silmesini engelle
        if (userId === req.user.id) {
            return res.status(400).json({ message: 'Kendi hesabınızı silemezsiniz.' });
        }
        
        const user = await User.findByPk(userId);
        
        if (!user) {
            return res.status(404).json({ message: 'Kullanıcı bulunamadı.' });
        }
        
        const username = user.username;
        await user.destroy();
        closeSessions(req.app.get('io'), userId);
        
        res.status(200).json({
            message: `${username} kullanıcısı silindi.`
        });
    } catch (error) {
        console.error('Kullanıcı Silme Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// ✅ KULLANICI ONAY/REDDET (Sadece Admin)
router.post('/approve-user', verifyAdmin, async (req, res) => {
    try {
        const { userId, approve } = req.body;
        
        if (!userId || approve === undefined) {
            return res.status(400).json({ message: 'Kullanıcı ID ve onay durumu gereklidir.' });
        }
        
        const user = await User.findByPk(userId);
        
        if (!user) {
            return res.status(404).json({ message: 'Kullanıcı bulunamadı.' });
        }
        
        // Eğer red ise, kullanıcıyı sil
        if (!approve) {
            const username = user.username;
            await user.destroy();
            return res.status(200).json({
                message: `${username} kullanıcısı reddedildi ve silindi.`
            });
        }
        
        // Onaylandıysa, isApproved'ı güncelle
        user.isApproved = true;
        await user.save();
        
        res.status(200).json({
            message: `${user.username} kullanıcısı onaylandı.`,
            user: {
                id: user.id,
                username: user.username,
                isApproved: user.isApproved
            }
        });
    } catch (error) {
        console.error('Kullanıcı Onaylama Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

const idFrom = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

// 📜 ÇİP HAREKETLERİ (Sadece Admin): herkesin son hareketleri, ?userId= ile tek oyuncu
router.get('/chip-log', verifyAdmin, async (req, res) => {
    try {
        const userId = idFrom(req.query.userId);
        const before = idFrom(req.query.before);
        const currency = req.query.type === 'tournament' ? 'tournamentChips' : 'chips';
        res.status(200).json(userId ? await listChipLog(userId, currency, before) : await listAllChipLog(before));
    } catch (error) {
        console.error('Çip Hareketleri Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

// 💾 YEDEK (Sadece Admin): bütün veritabanı, şifre hash'leri dahil
router.get('/backup', verifyAdmin, async (req, res) => {
    try {
        const backup = await createBackup();
        console.log(`💾 Yedek indirildi: ${req.user.username}`);
        res.set('Cache-Control', 'no-store').status(200).json(backup);
    } catch (error) {
        console.error('Yedek Hatası:', error);
        res.status(500).json({ message: 'Yedek alınamadı.' });
    }
});

router.get('/backup/last', verifyAdmin, async (req, res) => {
    try {
        res.status(200).json({ at: await lastBackupAt() });
    } catch (error) {
        console.error('Yedek Tarihi Hatası:', error);
        res.status(500).json({ message: 'Sunucu hatası oluştu.' });
    }
});

module.exports = router;
