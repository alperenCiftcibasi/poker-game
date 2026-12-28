import React, { useState, useEffect, useRef } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import io from 'socket.io-client';
import './App.css';

import LoginPage from './components/LoginPage';
import LobbyPage from './components/LobbyPage';
import TablePage from './components/TablePage';
import LeaderboardModal from './components/LeaderboardModal';
import AdminPanel from './components/AdminPanel';
import BuyInModal from './components/BuyInModal';
import AccountModal from './components/AccountModal';
import TreatModal from './components/TreatModal';
import HistoryModal from './components/HistoryModal';
import { TREATS } from './treats';
import Avatar from './components/Avatar';
import { chipIcon, stackIcon } from './utils/currency';
import { SERVER_URL } from './config';
import { showToast } from './utils/toast';
import { handName } from './utils/handName';
import Toasts from './components/Toasts';
import { playSound, isMuted, toggleMute } from './utils/sounds';

// Aksiyon logu için Türkçe etiketler (Faz 4.4)
function formatAction(username, action, amount) {
  if (action === 'raise') return `${username} ${amount}'e yükseltti`;
  if (action === 'call') return `${username} gördü`;
  if (action === 'check') return `${username} pas geçti`;
  if (action === 'fold') return `${username} çekildi`;
  return `${username} ${action}`;
}

function App() {
  const [socket, setSocket] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting'); // connecting | connected | disconnected | maintenance
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('poker_token') || '');
  const [tableState, setTableState] = useState(null);
  const [myCards, setMyCards] = useState([]);
  const [myHandRank, setMyHandRank] = useState('');
  // Elimizdeki kombinasyonu (pair/two pair/straight...) oluşturan kartların anahtarları.
  const [myComboCards, setMyComboCards] = useState([]);
  const [revealMessages, setRevealMessages] = useState([]);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState(null); // null = henüz yüklenmedi
  const [showTournamentLeaderboard, setShowTournamentLeaderboard] = useState(false);
  const [tournamentLeaderboardData, setTournamentLeaderboardData] = useState(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showHistory, setShowHistory] = useState(false); // 📊 istatistik + el geçmişi
  // Profil fotoğrafı önbellek-kırma sürümü: değişince kendi avatarımız her yerde tazelenir.
  const [avatarVersion, setAvatarVersion] = useState(() => Number(localStorage.getItem('poker_avatar_v')) || 1);
  const [activeProposal, setActiveProposal] = useState(null);
  const [voteResult, setVoteResult] = useState(null);
  const [showBuyInModal, setShowBuyInModal] = useState(false);
  const [buyInBank, setBuyInBank] = useState(null); // null = bakiye yükleniyor
  // Yalnız bize gelen koltuk bilgisi: kasadaki çip + el sonunu bekleyen çip eklemesi
  const [seatInfo, setSeatInfo] = useState(null);
  // Çip ekleme modalı; sınırlar açılış anında sabitlenir ki seçim yaparken değer kaymasın
  const [topUpInfo, setTopUpInfo] = useState(null); // { bank, settings }
  const [tournamentNotice, setTournamentNotice] = useState(''); // 🏆 "3. oldunuz" gibi kısa bildirim
  const [gameLog, setGameLog] = useState([]); // Faz 4.4: aksiyon/olay logu
  const [chatMessages, setChatMessages] = useState([]); // Masaya özel yazılı sohbet
  const [reactions, setReactions] = useState({}); // 😀 userId → { id, emoji } (birkaç saniye görünür)
  const [badgeNotices, setBadgeNotices] = useState([]); // 🎖️ masada yeni kazanılan rozetler
  const [teaAnims, setTeaAnims] = useState([]); // 🍵 Uçan çay animasyonları (geçici, kendini temizler)
  const [treatTarget, setTreatTarget] = useState(null); // ➕ Ismarlama modalı hedefi: { id, username }
  const [muted, setMuted] = useState(isMuted()); // Faz 5: ses aç/kapa
  const winnerKeyRef = useRef(''); // aynı elin kazananını loga bir kez ekle
  const myIdRef = useRef(null);    // socket dinleyicileri için taze kullanıcı id'si
  const navigateRef = useRef(null); // socket dinleyicilerinden yönlendirme için taze navigate
  const boardLenRef = useRef(-1);   // ortak kart sayısı arttığında (flop/turn/river) ses çal; -1 = ilk state, ses yok

  const navigate = useNavigate();
  const location = useLocation();

  // Socket dinleyicileri closure'da eski user'ı yakalamasın diye id'yi ref'te tut
  myIdRef.current = user?.id ?? null;
  // Socket efekti [token]'a bağlı; navigate'i doğrudan kullanmak yerine ref'ten okuruz
  // (deps'i şişirip her yönlendirmede socket'i sıfırlamamak için).
  navigateRef.current = navigate;

  // --- 1. ETKİ: AUTH GUARD (GİRİŞ KONTROLÜ VE YÖNLENDİRME) ---
  // Bu efekt sadece giriş yapılıp yapılmadığını ve token geçerliliğini kontrol eder.
  useEffect(() => {
    if (!token) {
      if (location.pathname !== '/login') {
        navigate('/login');
      }
    } else {
      // Token varsa ama login sayfasına gidilmişse, lobby'ye yönlendir
      if (location.pathname === '/login') {
        navigate('/lobby');
        return;
      }
      
      try {
        // LocalStorage'dan kullanıcı bilgisini al
        const savedUser = localStorage.getItem('poker_user');
        if (savedUser) {
          setUser(JSON.parse(savedUser));
        } else {
          // Eğer yoksa token'dan decode et (geriye dönük uyumluluk)
          const base64Url = token.split('.')[1];
          const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
          const jsonPayload = decodeURIComponent(window.atob(base64).split('').map(function(c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
          }).join(''));
          const decodedToken = JSON.parse(jsonPayload);
          setUser({ id: decodedToken.id, username: decodedToken.username, isAdmin: false });
        }
      } catch (e) {
        localStorage.removeItem('poker_token');
        localStorage.removeItem('poker_user');
        setToken('');
        navigate('/login');
      }
    }
  }, [token, navigate, location.pathname]);

  // --- 1.5. ETKİ: TAZE KULLANICI BİLGİSİ (isAdmin/chips senkronu) ---
  // localStorage'daki poker_user, giriş anındaki isAdmin/chips değerini tutar.
  // Bir oyuncuya sonradan admin yetkisi verilirse (veya çip güncellenirse) bu
  // önbellek eskir ve oyuncu yeniden giriş yapana kadar admin panelini göremez.
  // Bunu önlemek için token varken sunucudan taze bilgiyi çekip state + önbelleği
  // güncelliyoruz. Böylece sayfa yenilenince admin butonu kendiliğinden çıkar.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch(`${SERVER_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((fresh) => {
        if (cancelled || !fresh) return;
        setUser((prev) => {
          const merged = { ...(prev || {}), ...fresh };
          localStorage.setItem('poker_user', JSON.stringify(merged));
          return merged;
        });
      })
      .catch(() => {}); // Ağ hatası: mevcut önbellekli bilgiyle devam et
    return () => {
      cancelled = true;
    };
  }, [token]);

  // --- 2. ETKİ: SOCKET YÖNETİMİ ---
  // Bu efekt sadece SOCKET bağlantısını yönetir. Sayfa değişince kopmaz.
  useEffect(() => {
    let newSocket = null;
    let maintenanceRetry = null;

    if (token) {
      // transports: sadece websocket. Varsayılan long-polling ile başlayıp yükseltiyor;
      // polling'de kalırsa oyuncu başına ~25 sn'de bir HTTP isteği atar ve tünelin
      // (ngrok) aylık istek kotasını eritir. WebSocket'te tüm oyun trafiği tek istek sayılır.
      newSocket = io(SERVER_URL, { auth: { token }, transports: ['websocket'] });
      setSocket(newSocket);
      setConnectionStatus('connecting');

      // Loga yeni satır ekle (en yeni üstte, son 50 kayıt)
      const addLog = (kind, text) =>
        setGameLog(prev => [{ id: Date.now() + Math.random(), kind, text }, ...prev].slice(0, 50));

      // B17: Gerçek bağlantı durumu takibi + otomatik yeniden bağlanma sonrası masaya geri katılma
      newSocket.on('connect', () => {
        setConnectionStatus('connected');
        // Masadaysak yeniden bağlanınca gizli kartlar/masa state'i geri gelsin
        if (window.location.pathname.startsWith('/table/')) {
          const tableId = window.location.pathname.split('/')[2];
          newSocket.emit('viewTable', tableId);
        }
      });
      newSocket.on('disconnect', (reason) => {
        setConnectionStatus('disconnected');
        // Sunucu oturumu kapattı (şifre başka cihazda değişti / hesap silindi). socket.io bu durumda
        // kendiliğinden denemez; bağlanınca token reddedilir ve giriş ekranına düşülür.
        if (reason === 'io server disconnect') newSocket.connect();
      });
      newSocket.on('connect_error', (err) => {
        // Sunucu ayakta ama veritabanı henüz yok. Sunucu reddedince socket.io kendiliğinden
        // yeniden denemez, elle bağlan.
        if (err?.data?.maintenance) {
          setConnectionStatus('maintenance');
          clearTimeout(maintenanceRetry);
          maintenanceRetry = setTimeout(() => newSocket.connect(), 5000);
          return;
        }
        setConnectionStatus('disconnected');
        // Kimlik doğrulama hatasında token'ı temizle → login'e yönlendir (Efekt 1 halleder)
        if (err && /token/i.test(err.message || '')) {
          localStorage.removeItem('poker_token');
          localStorage.removeItem('poker_user');
          setToken('');
        }
      });

      newSocket.on('tableUpdated', (state) => {
        setTableState(state);
        // Reconnect durumunda proposal senkronizasyonu
        if (state.activeProposal) {
          setActiveProposal(state.activeProposal);
        } else {
          setActiveProposal(null);
        }
        // Ortak kart(lar) masaya geldiğinde ses çal (flop/turn/river).
        // -1 = mount/reconnect sonrası ilk state → yanlış tetikleme olmasın diye ses yok.
        const boardLen = state.communityCards?.length || 0;
        if (boardLenRef.current >= 0 && boardLen > boardLenRef.current) playSound('board');
        boardLenRef.current = boardLen;

        // Kazananı loga bir kez ekle (yeni elde ref sıfırlanır)
        if (state.gameState === 'finished' && state.results && state.results.length) {
          const key = String(state.handNumber);
          if (winnerKeyRef.current !== key) {
            winnerKeyRef.current = key;
            const icon = stackIcon(state);
            // Log en yeniyi üste koyar; en büyük kazanç üstte kalsın diye tersten ekle
            [...state.results].reverse().forEach(r =>
              addLog('winner', `🏆 ${r.username} ${r.amount} ${icon} kazandı${r.hand ? ` — ${handName(r.hand)}` : ''}`));
            playSound('win');
          }
        } else if (state.gameState === 'pre-flop') {
          winnerKeyRef.current = '';
        }
      });
      newSocket.on('seatInfo', setSeatInfo);
      // 🏆 Sit & Go olayları: log satırı, kendimle ilgiliyse masada bildirim
      newSocket.on('tournamentEvent', (e) => {
        const notify = (text) => {
          setTournamentNotice(text);
          setTimeout(() => setTournamentNotice(prev => (prev === text ? '' : prev)), 10000);
        };
        const prizeNote = e.prize > 0 ? ' Ödülünüz turnuva bitince hesabınıza geçer.' : '';
        if (e.type === 'started') {
          setTournamentNotice('');
          addLog('winner', `🏆 Turnuva başladı! Ödül havuzu: ${e.prizePool}`);
        } else if (e.type === 'level') {
          addLog('info', `⬆️ Seviye ${e.level}: blindlar ${e.smallBlind}/${e.bigBlind}`);
        } else if (e.type === 'eliminated') {
          addLog('info', `❌ ${e.username} elendi (${e.place}.)`);
          if (e.id === myIdRef.current) notify(`Turnuvayı ${e.place}. sırada bitirdiniz.${prizeNote}`);
        } else if (e.type === 'finished') {
          const winner = e.places.find(x => x.place === 1);
          addLog('winner', `🏆 Turnuvayı ${winner.username} kazandı! (+${winner.prize})`);
          if (winner.id === myIdRef.current) notify(`🎉 Tebrikler, turnuvayı kazandınız! +${winner.prize}`);
          playSound('win');
        }
      });
      newSocket.on('receiveCards', (data) => { setMyCards(data.cards); setMyComboCards([]); if (data.cards?.length) playSound('deal'); });
      newSocket.on('handRankUpdate', (data) => { setMyHandRank(data.rank); setMyComboCards(data.comboCards || []); });
      newSocket.on('actionBroadcast', (data) => {
        addLog('action', formatAction(data.username, data.action, data.amount));
        // Her aksiyonun kendi sesi; all-in (call/raise tüm çipi götürdüyse) hepsini ezer.
        if (data.allIn) {
          playSound('allin');
        } else if (['fold', 'check', 'call', 'raise'].includes(data.action)) {
          playSound(data.action);
        }
      });
      newSocket.on('cardRevealed', (data) => {
        setRevealMessages(prev => [...prev, data]);
        setTimeout(() => setRevealMessages(prev => prev.slice(1)), 5000);
        addLog('reveal', `👁 ${data.username} kart açtı`);
        playSound('flip');
      });
      newSocket.on('showMuckResult', (data) => {
        addLog('reveal', `🙈 ${data.username} kartlarını göstermedi`);
      });
      newSocket.on('newProposal', (proposal) => {
        setActiveProposal(proposal);
      });
      newSocket.on('voteResult', (result) => {
        setActiveProposal(null);
        setVoteResult(result);
        setTimeout(() => setVoteResult(null), 5000);
        addLog('vote', result.passed ? '🗳 Oylama kabul edildi' : result.cancelled ? '🗳 Oylama iptal edildi' : '🗳 Oylama reddedildi');
      });
      newSocket.on('settingChanged', (data) => {
        setVoteResult({ passed: true, setting: data.setting, newValue: data.newValue, immediate: true });
        setTimeout(() => setVoteResult(null), 3000);
      });
      // Masa sohbeti: masaya girişte geçmiş, sonra tek tek yeni mesajlar
      newSocket.on('chatHistory', (history) => {
        setChatMessages(Array.isArray(history) ? history : []);
      });
      newSocket.on('chatMessage', (msg) => {
        setChatMessages(prev => [...prev, msg].slice(-100));
        // Başkasından gelen mesajda hafif bildirim sesi (kendi mesajım sessiz)
        if (msg && msg.userId !== myIdRef.current) playSound('chat');
      });
      // 🍵🥛 Ismarlama: hedef koltuğa uçan öğe animasyonu + log satırı + ses.
      // (revealMessages kalıbı: geçici state'e koy, birkaç saniye sonra temizle.)
      newSocket.on('teaReceived', (data) => {
        if (!data || !data.id) return;
        setTeaAnims(prev => [...prev, data]);
        // CSS uçuş 3s ve konduğu yerde opak bekler (solmaz); kaldırınca aynı noktadaki
        // kalıcı öğe (tableState players[].treat → Seat treat) kesintisiz devralır.
        setTimeout(() => setTeaAnims(prev => prev.filter(t => t.id !== data.id)), 3400);
        const meId = myIdRef.current;
        const fromLabel = data.fromId === meId ? 'Sen' : data.fromUsername;
        const toLabel = data.toId === data.fromId ? 'kendine'
          : data.toId === meId ? 'sana'
          : `${data.toUsername}'e`;
        const verb = data.fromId === meId ? 'ısmarladın' : 'ısmarladı';
        const costNote = data.fromId === meId ? ` (−${data.cost} 🍪)` : '';
        const t = TREATS[data.item] || TREATS.tea;
        addLog('tea', `${t.emoji} ${fromLabel}, ${toLabel} ${t.name.toLowerCase()} ${verb}${costNote}`);
        playSound('tea');
      });
      newSocket.on('reaction', ({ id, userId, emoji }) => {
        setReactions(prev => ({ ...prev, [userId]: { id, emoji } }));
        setTimeout(() => setReactions(prev => {
          if (prev[userId]?.id !== id) return prev; // bu arada yenisi geldi
          const { [userId]: _, ...rest } = prev;
          return rest;
        }), 3500);
      });
      newSocket.on('badgesEarned', (earned) => {
        const notices = earned.map(e => ({
          key: `${e.userId}-${e.badges.map(b => b.id).join()}`,
          text: `${e.userId === myIdRef.current ? 'Rozet kazandınız' : `${e.username} rozet kazandı`}: ${e.badges.map(b => `${b.icon} ${b.name}`).join(', ')}`
        }));
        notices.forEach(n => addLog('winner', `🎖️ ${n.text}`));
        setBadgeNotices(prev => [...prev, ...notices]);
        setTimeout(() => setBadgeNotices(prev => prev.filter(n => !notices.includes(n))), 7000);
      });
      // Masa doluyken oturma talebi kuyruğa alındı
      newSocket.on('queued', (data) => {
        addLog('info', `⏳ Masa dolu — oturma sırasına alındınız (sıra #${data?.position ?? '?'}).`);
      });
      newSocket.on('error', (message) => showToast(message, 'error'));
      // Masa admin tarafından silindi: masadaki/izleyen herkesi bilgilendir ve lobiye at.
      newSocket.on('tableClosed', (data) => {
        showToast(data?.message || 'Bu masa kapatıldı.', 'error');
        setTableState(null);
        setMyCards([]);
        setMyHandRank('');
        setMyComboCards([]);
        navigateRef.current?.('/lobby');
      });

      return () => {
        clearTimeout(maintenanceRetry);
        newSocket.disconnect();
        setSocket(null);
      };
    }
  }, [token]); // Sadece token değişince socket sıfırlanır

  // --- 3. ETKİ: İZLEYİCİ MODU (URL DİNLEME) ---
  // Masaya gidildiğinde otomatik 'viewTable' gönderir.
  // Masadan ayrılınca state'leri temizler.
  useEffect(() => {
    if (socket && location.pathname.startsWith('/table/')) {
      const tableId = location.pathname.split('/')[2];
      socket.emit('viewTable', tableId);
    } else if (!location.pathname.startsWith('/table/')) {
      // Masadan ayrılınca state'leri temizle (ama oyuncuyu masadan çıkarma)
      setTableState(null);
      setSeatInfo(null);
      setTopUpInfo(null);
      setTournamentNotice('');
      setMyCards([]);
      setMyHandRank('');
      setMyComboCards([]);
      setRevealMessages([]);
      setActiveProposal(null);
      setVoteResult(null);
      setGameLog([]);
      setChatMessages([]);
      setReactions({});
      setBadgeNotices([]);
      winnerKeyRef.current = '';
      boardLenRef.current = -1;
    }
  }, [socket, location.pathname]);


  // --- İŞLEV FONKSİYONLARI ---

  // Admin şifreyi sıfırladıysa { mustChangePassword, message } döner; giriş ekranı yeni şifre ister.
  const handleLogin = async (username, password, newPassword) => {
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, newPassword }),
      });
      const data = await res.json();
      if (data.token) {
        localStorage.setItem('poker_token', data.token);
        localStorage.setItem('poker_user', JSON.stringify(data.user)); // Kullanıcı bilgisini kaydet
        setToken(data.token);
        setUser(data.user); // User state'ini güncelle
        navigate('/lobby');
      } else if (data.mustChangePassword) {
        return data;
      } else {
        showToast(data.message, 'error');
      }
    } catch (error) {
      showToast('Giriş sunucusuna ulaşılamadı.', 'error');
    }
  };

  const handleLogout = () => {
    if (!confirmForfeit()) return;
    const me = tableState?.players?.find(p => p.id === user?.id);
    if (socket && me && !me.pendingLeave) socket.emit('leaveTable', tableState.id);
    localStorage.removeItem('poker_token');
    localStorage.removeItem('poker_user');
    setToken('');
    setUser(null);
    setTableState(null);
    setMyCards([]);
    if (socket) socket.disconnect();
    setSocket(null);
    navigate('/login');
  };

  // Hesap güncellendi (kullanıcı adı değişikliği yeni token döndürür).
  // Yeni token'ı kaydetmek socket'i yeni kimlikle yeniden bağlar (Efekt 2),
  // ve /me efekti (Efekt 1.5) taze kullanıcı bilgisini çeker.
  const handleAccountUpdated = ({ token: newToken, user: newUser }) => {
    if (newToken) {
      localStorage.setItem('poker_token', newToken);
      setToken(newToken);
    }
    if (newUser) {
      setUser((prev) => {
        const merged = { ...(prev || {}), ...newUser };
        localStorage.setItem('poker_user', JSON.stringify(merged));
        return merged;
      });
    }
  };

  // Profil fotoğrafı güncellendi/kaldırıldı: sürümü artır (kendi avatarımız her yerde
  // yeniden çekilir) ve user.hasAvatar'ı senkronla; localStorage'a da yaz.
  const handleAvatarUpdated = (hasNow) => {
    setAvatarVersion((v) => {
      const next = v + 1;
      localStorage.setItem('poker_avatar_v', String(next));
      return next;
    });
    setUser((prev) => {
      if (!prev) return prev;
      const merged = { ...prev, hasAvatar: !!hasNow };
      localStorage.setItem('poker_user', JSON.stringify(merged));
      return merged;
    });
  };

  // Masaya oturmadan önce buy-in modalını aç ve taze bakiyeyi getir
  const handleOpenBuyIn = async () => {
    if (!socket || !tableState) return;
    if (tableState.tournament) {
      // Sit & Go: giriş sabit, miktar seçilmez
      const { entryFee } = tableState.tournament;
      const icon = chipIcon(tableState.settings?.type);
      if (window.confirm(`Turnuvaya kaydolmak istiyor musunuz?\n\nGiriş ücreti ${entryFee} ${icon}, turnuva başlarken hesabınızdan düşülür. O zamana kadar kaydınızı ücretsiz iptal edebilirsiniz.`)) {
        socket.emit('joinTable', { tableId: tableState.id });
      }
      return;
    }
    setShowBuyInModal(true);
    setBuyInBank(null);
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const isTournament = tableState?.settings?.type === 'tournament';
      if (res.ok) {
        const data = await res.json();
        // Turnuva masasında turnuva çipi bakiyesini, normal masada normal çip bakiyesini göster.
        setBuyInBank(isTournament ? (data.tournamentChips ?? 0) : data.chips);
      } else {
        setBuyInBank(isTournament ? 0 : (user?.chips ?? 0));
      }
    } catch (error) {
      const isTournament = tableState?.settings?.type === 'tournament';
      setBuyInBank(isTournament ? 0 : (user?.chips ?? 0));
    }
  };

  const handleConfirmBuyIn = (buyIn) => {
    if (socket && tableState) socket.emit('joinTable', { tableId: tableState.id, buyIn });
    setShowBuyInModal(false);
  };

  // ➕ Otururken kasadan çip ekleme: sınırlar sunucudaki topUp kontrolüyle aynı
  const handleOpenTopUp = () => {
    const me = tableState?.players?.find(p => p.id === user?.id);
    if (!me || !seatInfo) return;
    const { settings } = tableState;
    const max = settings.maxBuyIn > 0 ? settings.maxBuyIn - me.chips : 0; // 0 = sınırsız
    if (settings.maxBuyIn > 0 && max <= 0) {
      showToast(`Masadaki çipiniz zaten üst sınırda (${settings.maxBuyIn}).`, 'error');
      return;
    }
    setTopUpInfo({
      bank: seatInfo.bankChips,
      settings: { ...settings, minBuyIn: me.chips === 0 ? settings.minBuyIn : 0, maxBuyIn: max }
    });
  };

  const handleTopUp = (amount) => {
    if (socket && tableState) socket.emit('topUp', { tableId: tableState.id, amount });
    setTopUpInfo(null);
  };

  const handleUseTimeBank = () => {
    if (socket && tableState) socket.emit('useTimeBank', tableState.id);
  };

  const handleSitOut = (sitOut) => {
    if (socket && tableState) socket.emit('setSitOut', { tableId: tableState.id, sitOut });
  };

  // Süren turnuvadan çıkmak elenmek demektir; yanlışlıkla olmasın diye onay iste.
  // Oyunda değilsek veya zaten çekiliyorsak sormadan true döner.
  const confirmForfeit = () => {
    const me = tableState?.players?.find(p => p.id === user?.id);
    if (tableState?.tournament?.status !== 'running' || !me || me.pendingLeave) return true;
    return window.confirm('Turnuvadan çekilirseniz bu elin sonunda elenirsiniz ve giriş ücreti iade edilmez. Çekilmek istiyor musunuz?');
  };

  const handleLeaveTable = () => {
    if (socket && tableState && confirmForfeit()) {
      socket.emit('leaveTable', tableState.id);
    }
  };

  // Lobiye dönüş: oturuyorsak masadan da kalk (el ortasındaysa sunucu "el bitince
  // ayrıl" olarak işler). pendingLeave zaten açıksa tekrar emit etme — toggle kapatır.
  const handleGoToLobby = () => {
    if (!confirmForfeit()) return;
    if (socket && tableState) {
      const me = tableState.players?.find(p => p.id === user?.id);
      if (me && !me.pendingLeave) socket.emit('leaveTable', tableState.id);
      socket.emit('leaveTableView');
    }
    navigate('/lobby');
  };

  const handleAction = (action, amount) => {
    if (socket && tableState) socket.emit('playerAction', { tableId: tableState.id, action, amount });
  };

  const handleRevealCards = (cardIndices) => {
    if (socket && tableState) socket.emit('revealCards', { tableId: tableState.id, cardIndices });
  };

  const handleShowMuckDecision = (show) => {
    if (socket && tableState) socket.emit('showMuckDecision', { tableId: tableState.id, show });
  };
  
  const handleStartGame = () => {
    if (socket && tableState) socket.emit('startGame', tableState.id);
  };

  const handleProposeSettingChange = (setting, value) => {
    if (socket && tableState) {
      socket.emit('proposeSettingChange', { tableId: tableState.id, setting, value });
    }
  };

  const handleVote = (vote) => {
    if (socket && tableState) {
      socket.emit('voteOnProposal', { tableId: tableState.id, vote });
    }
  };

  const handleSendChat = (text) => {
    if (socket && tableState) {
      socket.emit('chatMessage', { tableId: tableState.id, text });
    }
  };

  const handleSendReaction = (emoji) => {
    if (socket && tableState) socket.emit('sendReaction', { tableId: tableState.id, emoji });
  };

  // 🍵🥛 Bir oyuncuya (ya da kendine) öğe ısmarla: bedel sunucuda bakiyeden düşülür.
  const handleSendTea = (toUserId, item) => {
    if (socket && tableState) {
      socket.emit('sendTea', { tableId: tableState.id, toUserId, item });
    }
  };

  // ➕ Koltuktaki ısmarlama butonuna basıldı: modalı hedef oyuncuyla aç.
  const handleOpenTreat = (target) => setTreatTarget(target);

  const handleOpenLeaderboard = async () => {
    setShowLeaderboard(true);
    setLeaderboardData(null); // Reset to loading state
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/leaderboard`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (!res.ok) {
        console.error('Leaderboard API hatası:', res.status, res.statusText);
        const errorData = await res.json().catch(() => ({ message: 'Bilinmeyen hata' }));
        console.error('Hata detayı:', errorData);
        showToast(`Lider tablosu yüklenemedi: ${errorData.message || res.statusText}`, 'error');
        setLeaderboardData([]); // Set to empty on error
        return;
      }
      
      const data = await res.json();
      console.log('Leaderboard verisi:', data);
      setLeaderboardData(data);
    } catch (error) {
      console.error('Leaderboard yüklenemedi:', error);
      showToast('Lider tablosu yüklenirken bir hata oluştu.', 'error');
      setLeaderboardData([]); // Set to empty on error
    }
  };

  const handleCloseLeaderboard = () => {
    setShowLeaderboard(false);
    // State'i temizle, bir sonraki açılışta tekrar yüklesin
    setLeaderboardData(null);
  };

  const handleOpenTournamentLeaderboard = async () => {
    setShowTournamentLeaderboard(true);
    setTournamentLeaderboardData(null); // yükleniyor durumuna al
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/leaderboard/tournament`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ message: 'Bilinmeyen hata' }));
        showToast(`Turnuva lider tablosu yüklenemedi: ${errorData.message || res.statusText}`, 'error');
        setTournamentLeaderboardData([]);
        return;
      }

      const data = await res.json();
      setTournamentLeaderboardData(data);
    } catch (error) {
      console.error('Turnuva lider tablosu yüklenemedi:', error);
      showToast('Turnuva lider tablosu yüklenirken bir hata oluştu.', 'error');
      setTournamentLeaderboardData([]);
    }
  };

  const handleCloseTournamentLeaderboard = () => {
    setShowTournamentLeaderboard(false);
    setTournamentLeaderboardData(null);
  };

  const handleOpenAdminPanel = () => {
    setShowAdminPanel(true);
  };

  const handleCloseAdminPanel = () => {
    setShowAdminPanel(false);
  };
  
  return (
    <div className="app-container">
      <Toasts />
      {token && connectionStatus !== 'connected' && (
        <div className="connection-banner">
          {connectionStatus === 'connecting'
            ? '🔌 Sunucuya bağlanılıyor…'
            : connectionStatus === 'maintenance'
            ? '🛠️ Sunucu bakımda veya yeni açılıyor. Hazır olunca kendiliğinden bağlanacak…'
            : '⚠️ Bağlantı koptu, yeniden bağlanılıyor…'}
        </div>
      )}
      {token && (
        <div className="top-bar">
          <button
            onClick={() => setShowAccount(true)}
            className="account-button"
            title="Hesap Ayarları"
          >
            {user?.id ? (
              <Avatar
                userId={user.id}
                username={user.username}
                size={40}
                version={avatarVersion}
                hasAvatar={user.hasAvatar}
              />
            ) : '👤'}
          </button>
          <button
            onClick={() => setMuted(toggleMute())}
            className="sound-button"
            title={muted ? 'Sesi Aç' : 'Sesi Kapat'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button onClick={() => setShowHistory(true)} className="history-button" title="İstatistik ve El Geçmişi">
            📊
          </button>
          {user?.isAdmin && (
            <button onClick={handleOpenAdminPanel} className="admin-button" title="Admin Paneli">
              ⚙️
            </button>
          )}
          <button onClick={handleOpenTournamentLeaderboard} className="tournament-leaderboard-button" title="Turnuva Lider Tablosu">
            🏅
          </button>
          <button onClick={handleOpenLeaderboard} className="leaderboard-button" title="Lider Tablosu">
            🏆
          </button>
          <button onClick={handleLogout} className="logout-button">Çıkış Yap</button>
        </div>
      )}
      
      <LeaderboardModal
        show={showLeaderboard}
        onClose={handleCloseLeaderboard}
        leaderboardData={leaderboardData}
        token={token}
      />

      <LeaderboardModal
        show={showTournamentLeaderboard}
        onClose={handleCloseTournamentLeaderboard}
        leaderboardData={tournamentLeaderboardData}
        token={token}
        type="tournament"
        title="🏅 Turnuva Lider Tablosu"
        chipField="tournamentChips"
        icon="💎"
      />

      <AdminPanel
        show={showAdminPanel}
        onClose={handleCloseAdminPanel}
        token={token}
      />

      <BuyInModal
        show={showBuyInModal}
        onClose={() => setShowBuyInModal(false)}
        onConfirm={handleConfirmBuyIn}
        bank={buyInBank}
        settings={tableState?.settings}
        tableName={tableState ? `Masa #${tableState.id}` : ''}
      />

      <BuyInModal
        show={!!topUpInfo && !!tableState}
        onClose={() => setTopUpInfo(null)}
        onConfirm={handleTopUp}
        bank={topUpInfo?.bank}
        settings={topUpInfo?.settings}
        title="➕ Çip Ekle"
        confirmLabel="Ekle"
        insufficientText="Çip eklemek için kasanız yeterli değil."
        note="Elin içindeyseniz çipler el bitince masaya gelir."
      />

      <AccountModal
        show={showAccount}
        onClose={() => setShowAccount(false)}
        token={token}
        user={user}
        onAccountUpdated={handleAccountUpdated}
        socketId={socket?.id}
        onAvatarUpdated={handleAvatarUpdated}
        avatarVersion={avatarVersion}
      />

      <HistoryModal
        show={showHistory}
        onClose={() => setShowHistory(false)}
        token={token}
      />

      <TreatModal
        show={!!treatTarget && !!tableState}
        target={treatTarget ? { ...treatTarget, isMe: treatTarget.id === user?.id } : null}
        onClose={() => setTreatTarget(null)}
        onBuy={(toUserId, item) => { handleSendTea(toUserId, item); setTreatTarget(null); }}
      />

      <Routes>
        <Route path="/login" element={<LoginPage onLogin={handleLogin} />} />
        <Route path="/lobby" element={token ? <LobbyPage socket={socket} isConnected={connectionStatus === 'connected'} token={token} user={user} /> : <div>Yükleniyor...</div>} />
        <Route path="/table/:tableId" element={
            token ? (
              <TablePage
                tableState={tableState}
                myCards={myCards}
                myHandRank={myHandRank}
                myComboCards={myComboCards}
                myInfo={user}
                onAction={handleAction}
                onStartGame={handleStartGame}
                onSit={handleOpenBuyIn}
                onLeave={handleLeaveTable}
                seatInfo={seatInfo}
                tournamentNotice={tournamentNotice}
                onOpenTopUp={handleOpenTopUp}
                onCancelTopUp={() => handleTopUp(0)}
                onSitOut={handleSitOut}
                onUseTimeBank={handleUseTimeBank}
                onGoLobby={handleGoToLobby}
                onRevealCards={handleRevealCards}
                onShowMuckDecision={handleShowMuckDecision}
                revealMessages={revealMessages}
                activeProposal={activeProposal}
                voteResult={voteResult}
                onProposeSettingChange={handleProposeSettingChange}
                onVote={handleVote}
                gameLog={gameLog}
                chatMessages={chatMessages}
                onSendChat={handleSendChat}
                onOpenTreat={handleOpenTreat}
                teaAnims={teaAnims}
                reactions={reactions}
                onSendReaction={handleSendReaction}
                badgeNotices={badgeNotices}
                avatarVersion={avatarVersion}
              />
            ) : <div>Yönlendiriliyor...</div>
        }/>
        <Route path="/" element={token ? <LobbyPage socket={socket} isConnected={connectionStatus === 'connected'} token={token} user={user} /> : <LoginPage onLogin={handleLogin} />} />
      </Routes>
    </div>
  );
}

export default App;