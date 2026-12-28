// 🔐 Oturumlar: token üretme, doğrulama ve kapatma. HTTP ve soket aynı kuralı kullanır.
//
// Token, kullanıcının tokenVersion değerini taşır. Şifre değişince sürüm artar; eski
// sürümlü tokenlar (diğer cihazlardaki oturumlar) o anda geçersiz olur.

const jwt = require('jsonwebtoken');
const User = require('../models/User');

const issueToken = (user) => jwt.sign(
    { id: user.id, username: user.username, v: user.tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn: '1d' }
);

// Geçerli oturumun güncel kullanıcısı; token bozuk/eski, hesap silinmiş ya da onaysızsa null.
// Veritabanına ulaşılamazsa fırlatır: kesinti, oturumun geçersiz olduğu anlamına gelmez.
async function resolveSession(token) {
    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        return null;
    }
    const user = await User.findByPk(payload.id, {
        attributes: ['id', 'username', 'isAdmin', 'isApproved', 'tokenVersion']
    });
    // v taşımayan eski tokenlar 0 sayılır: bu özellik gelirken kimse oturumundan düşmez
    if (!user || !user.isApproved || (payload.v || 0) !== user.tokenVersion) return null;
    return { id: user.id, username: user.username, isAdmin: user.isAdmin };
}

// HTTP: req.user'ı doldurur. adminOnly → yalnız yöneticiler geçer.
const requireSession = ({ adminOnly = false } = {}) => async (req, res, next) => {
    const header = req.header('Authorization');
    if (!header) return res.status(401).json({ message: 'Erişim reddedildi. Giriş yapmalısınız.' });
    try {
        // "Bearer <token>" veya yalnız token
        const user = await resolveSession(header.split(' ')[1] || header);
        if (!user) return res.status(401).json({ message: 'Oturumunuz geçersiz veya süresi dolmuş. Lütfen yeniden giriş yapın.' });
        if (adminOnly && !user.isAdmin) return res.status(403).json({ message: 'Bu işlem için admin yetkisi gereklidir.' });
        req.user = user;
    } catch (error) {
        console.error('Oturum doğrulanamadı:', error.message);
        return res.status(503).json({ message: 'Sunucuya şu an ulaşılamıyor. Lütfen birazdan tekrar deneyin.' });
    }
    next();
};

// Her soket, kullanıcısının odasına girer; oturumlar bu oda üzerinden kapatılır.
const userRoom = (userId) => `user_${userId}`;

// Kullanıcının açık soketlerini kapatır. exceptSocketId: işlemi yapan cihaz açık kalır
// (o cihaz yeni tokenla kendisi yeniden bağlanır).
function closeSessions(io, userId, exceptSocketId) {
    if (!io) return;
    let target = io.in(userRoom(userId));
    if (typeof exceptSocketId === 'string') target = target.except(exceptSocketId);
    target.disconnectSockets(true);
}

module.exports = { issueToken, resolveSession, requireSession, userRoom, closeSessions };
