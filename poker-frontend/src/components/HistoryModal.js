import React, { useState, useEffect, useCallback } from 'react';
import { MiniCard } from './table/Card';
import ChipLog from './ChipLog';
import { SERVER_URL } from '../config';
import { chipIcon } from '../utils/currency';
import { handName } from '../utils/handName';

const STREETS = [
  ['pre-flop', 'Flop öncesi', 0, 0],
  ['flop', 'Flop', 0, 3],
  ['turn', 'Turn', 3, 4],
  ['river', 'River', 4, 5]
];

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const netClass = (n) => (n > 0 ? 'plus' : n < 0 ? 'minus' : '');
const TYPE_ICONS = { sitgo: '🪙' };
const percent = (part, whole) => (whole > 0 ? `%${Math.round((part / whole) * 100)}` : '–');

function actionText({ action, amount, allIn }) {
  const text = {
    sb: `small blind ${amount}`,
    bb: `big blind ${amount}`,
    fold: 'çekildi',
    check: 'pas geçti',
    call: `gördü (${amount})`,
    raise: `${amount}'e yükseltti`
  }[action] || action;
  return allIn ? `${text} · all-in` : text;
}

function StatRow({ label, hint, value, className }) {
  return (
    <div className="hist-stat-row">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <strong className={className}>{value}</strong>
    </div>
  );
}

// Sit & Go sonuçları: kâr/zarar fişten değil, ödül − giriş ücretinden hesaplanır
function TournamentStats({ tournaments = [] }) {
  return tournaments.map(t => {
    const icon = chipIcon(t.currency);
    const net = t.prizes - t.fees;
    return (
      <React.Fragment key={t.currency}>
        <StatRow label="Turnuva" hint={t.currency === 'tournament' ? 'turnuva çipi girişli' : 'normal çip girişli'}
          value={`${t.played} katılım · ${t.wins} birincilik`} />
        <StatRow label="Toplam ödül" value={`${t.prizes} ${icon}`} />
        <StatRow label="Kâr / zarar" hint="ödüller − giriş ücretleri" value={`${signed(net)} ${icon}`} className={netClass(net)} />
      </React.Fragment>
    );
  });
}

function StatsView({ stats, icon, isSitGo }) {
  if (stats.hands === 0) return <p className="hist-empty">Henüz tamamlanmış eliniz yok.</p>;
  return (
    <div>
      {isSitGo && <TournamentStats tournaments={stats.tournaments} />}
      <StatRow label="Oynanan el" value={stats.hands} />
      <StatRow label="Kazanılan el" value={`${stats.handsWon} (${percent(stats.handsWon, stats.hands)})`} />
      {!isSitGo && <StatRow label="Kâr / zarar" value={`${signed(stats.net)} ${icon}`} className={netClass(stats.net)} />}
      <StatRow label="En büyük kazanç" hint="tek elde pottan alınan" value={`${stats.biggestPot} ${icon}`} />
      <StatRow
        label="Kart açmada kazanma" hint="showdown'a kalınan eller"
        value={`${stats.showdownsWon} / ${stats.showdowns} (${percent(stats.showdownsWon, stats.showdowns)})`}
      />
      <StatRow label="Ele girme oranı" hint="flop öncesi blind dışında çip koyma" value={percent(stats.voluntaryHands, stats.hands)} />
    </div>
  );
}

function BadgesView({ badges }) {
  const count = badges.filter(b => b.earnedAt).length;
  return (
    <div>
      <p className="hist-badge-count">{badges.length} rozetten {count} tanesini kazandınız. Tüm çip türleri sayılır.</p>
      <div className="hist-badges">
        {badges.map(b => (
          <div key={b.id} className={`hist-badge ${b.earnedAt ? 'earned' : ''}`}>
            <span className="hist-badge-icon" aria-hidden="true">{b.icon}</span>
            <strong>{b.name}</strong>
            <small>{b.description}</small>
            <small>{b.earnedAt
              ? `✅ ${new Date(b.earnedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}`
              : '🔒 Kazanılmadı'}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

const TITLES = { stats: 'İstatistiklerim', hands: 'El Geçmişim', badges: 'Rozetlerim', chips: 'Çip Hareketlerim' };

function HandDetail({ hand, icon }) {
  const names = Object.fromEntries(hand.players.map(p => [p.id, p.username]));
  return (
    <div className="hist-detail">
      {hand.players.map(p => (
        <div key={p.id} className="hist-player">
          <span className="hist-player-name">{p.username}{p.isMe ? ' (Siz)' : ''}</span>
          <span className="hist-player-cards">
            {p.cards.length > 0
              ? p.cards.map((c, i) => <MiniCard key={i} card={c} />)
              : <em>{p.folded ? 'çekildi' : 'göstermedi'}</em>}
            {p.hand && <small>{handName(p.hand)}</small>}
          </span>
          <strong className={netClass(p.net)}>{signed(p.net)} {icon}</strong>
        </div>
      ))}
      {STREETS.map(([key, label, from, to]) => {
        const actions = hand.actions.filter(a => a.street === key);
        if (hand.board.length < to || (actions.length === 0 && to === 0)) return null;
        return (
          <div key={key} className="hist-street">
            <div className="hist-street-title">
              {label} {hand.board.slice(from, to).map((c, i) => <MiniCard key={i} card={c} />)}
            </div>
            {actions.map((a, i) => (
              <div key={i} className="hist-action"><b>{names[a.id]}</b> {actionText(a)}</div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function HandRow({ hand, icon, open, onToggle }) {
  const me = hand.players.find(p => p.isMe);
  const winners = hand.players.filter(p => p.won > 0).map(p => p.username).join(', ');
  return (
    <div className="hist-hand">
      <button className="hist-hand-head" onClick={onToggle} aria-expanded={open}>
        <span className="hist-hand-cards">{me?.cards.map((c, i) => <MiniCard key={i} card={c} />)}</span>
        <span className="hist-hand-info">
          <span>{winners ? `🏆 ${winners}` : 'Çipler iade edildi'} · Pot {hand.pot} {icon}</span>
          <small>
            {new Date(hand.playedAt).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            {' · '}{hand.tableName} · {hand.smallBlind}/{hand.bigBlind}
          </small>
        </span>
        <strong className={netClass(me?.net)}>{signed(me?.net || 0)}</strong>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && <HandDetail hand={hand} icon={icon} />}
    </div>
  );
}

// 📊 Kişisel istatistikler + son 30 günün el geçmişi. Normal çip, turnuva çipi ve Sit & Go ayrı gösterilir.
function HistoryModal({ show, onClose, token }) {
  const [tab, setTab] = useState('stats'); // 'stats' | 'hands' | 'badges' | 'chips'
  const [type, setType] = useState('normal'); // 'normal' | 'tournament' | 'sitgo'
  const [stats, setStats] = useState(null);
  const [hands, setHands] = useState(null);
  const [badges, setBadges] = useState(null);
  const [badgesError, setBadgesError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');

  const get = useCallback(async (path) => {
    const res = await fetch(`${SERVER_URL}/api/stats/${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }, [token]);

  // Açılışta ve çip türü değişince tazele
  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    setStats(null);
    setHands(null);
    setHasMore(false);
    setOpenId(null);
    setError('');
    Promise.all([get(`me?type=${type}`), get(`hands?type=${type}`)])
      .then(([s, h]) => {
        if (cancelled) return;
        setStats(s);
        setHands(h.hands);
        setHasMore(h.hasMore);
      })
      .catch(() => { if (!cancelled) setError('Veriler yüklenemedi. Lütfen tekrar deneyin.'); });
    return () => { cancelled = true; };
  }, [show, type, get]);

  useEffect(() => {
    if (!show || tab !== 'badges') return;
    let cancelled = false;
    setBadges(null);
    setBadgesError(false);
    get('badges')
      .then(data => { if (!cancelled) setBadges(data); })
      .catch(() => { if (!cancelled) setBadgesError(true); });
    return () => { cancelled = true; };
  }, [show, tab, get]);

  if (!show) return null;

  // Sit & Go giriş ve ödülleri normal/turnuva çipi hareketlerinin içinde görünür
  const chipType = type === 'tournament' ? 'tournament' : 'normal';
  const icon = TYPE_ICONS[type] || chipIcon(type);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const page = await get(`hands?type=${type}&before=${hands[hands.length - 1].id}`);
      setHands(prev => [...prev, ...page.hands]);
      setHasMore(page.hasMore);
    } catch (e) {
      setError('Devamı yüklenemedi. Lütfen tekrar deneyin.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>📊 {TITLES[tab]}</h2>
          <button className="modal-close-btn" onClick={onClose} aria-label="Kapat">✕</button>
        </div>
        <div className="hist-tabs">
          <button className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>İstatistik</button>
          <button className={tab === 'hands' ? 'active' : ''} onClick={() => setTab('hands')}>El Geçmişi</button>
          <button className={tab === 'badges' ? 'active' : ''} onClick={() => setTab('badges')}>Rozetler</button>
          <button className={tab === 'chips' ? 'active' : ''} onClick={() => setTab('chips')}>Çipler</button>
          {tab !== 'badges' && <select value={tab === 'chips' ? chipType : type} onChange={(e) => setType(e.target.value)} disabled={loadingMore} aria-label="Çip türü">
            <option value="normal">🍪 Normal</option>
            <option value="tournament">💎 Turnuva çipi</option>
            {tab !== 'chips' && <option value="sitgo">🏆 Sit &amp; Go</option>}
          </select>}
        </div>
        <div className="hist-body">
          {error && ['stats', 'hands'].includes(tab) && <p className="hist-error">{error}</p>}
          {tab === 'chips' ? (
            <ChipLog path={`/api/stats/chips?type=${chipType}`} token={token} icon={chipIcon(chipType)} />
          ) : tab === 'badges' ? (
            badges ? <BadgesView badges={badges} />
              : <p className="hist-empty">{badgesError ? 'Rozetler yüklenemedi. Lütfen tekrar deneyin.' : 'Yükleniyor…'}</p>
          ) : !stats || !hands ? (
            !error && <p className="hist-empty">Yükleniyor…</p>
          ) : tab === 'stats' ? (
            <StatsView stats={stats} icon={icon} isSitGo={type === 'sitgo'} />
          ) : hands.length === 0 ? (
            <p className="hist-empty">Son 30 günde tamamlanmış eliniz yok.</p>
          ) : (
            <>
              {hands.map(h => (
                <HandRow key={h.id} hand={h} icon={icon} open={openId === h.id}
                  onToggle={() => setOpenId(openId === h.id ? null : h.id)} />
              ))}
              {hasMore && (
                <button className="hist-more" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? 'Yükleniyor…' : 'Daha eski eller'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = `
  .hist-badge-count { margin: 0 0 12px; color: #bdc3c7; font-size: 14px; }
  .hist-badges { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
  .hist-badge { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 12px 8px; border-radius: 10px; background: rgba(0,0,0,0.2); text-align: center; }
  .hist-badge.earned { background: #34495e; box-shadow: inset 0 0 0 1px #f1c40f; }
  .hist-badge-icon { font-size: 30px; line-height: 1.2; }
  .hist-badge:not(.earned) .hist-badge-icon { filter: grayscale(1); opacity: 0.5; }
  .hist-tabs { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 16px; border-bottom: 1px solid #34495e; }
  .hist-tabs button, .hist-tabs select { padding: 8px 12px; border-radius: 6px; border: 1px solid #46627f; background: #34495e; color: #ecf0f1; font-size: 14px; font-weight: bold; cursor: pointer; }
  .hist-tabs button.active { background: #2980b9; border-color: #2980b9; }
  .hist-tabs select { margin-left: auto; font-weight: normal; }
  .hist-body { padding: 12px 16px 20px; max-height: calc(80vh - 150px); overflow-y: auto; color: #ecf0f1; text-align: left; }
  .hist-body .plus { color: #2ecc71; }
  .hist-body .minus { color: #ff7b6b; }
  .hist-body small { display: block; color: #a9b7c4; font-size: 12px; font-weight: normal; }
  .hist-empty { text-align: center; color: #bdc3c7; padding: 24px 0; }
  .hist-error { background: #c0392b; border-radius: 6px; padding: 8px 12px; font-size: 14px; }
  .hist-stat-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,0.08); }
  .hist-stat-row strong { white-space: nowrap; }
  .hist-hand { border-bottom: 1px solid rgba(255,255,255,0.08); }
  .hist-hand-head { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 0; background: none; border: none; color: inherit; font-size: 14px; text-align: left; cursor: pointer; }
  .hist-hand-head:hover { background: rgba(255,255,255,0.04); }
  .hist-hand-cards { flex: none; min-width: 56px; }
  .hist-hand-info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .hist-detail { background: rgba(0,0,0,0.2); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; font-size: 13px; }
  .hist-player { display: flex; align-items: center; gap: 10px; padding: 4px 0; }
  .hist-player-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .hist-player-cards { flex: 1.4; }
  .hist-player-cards em { color: #a9b7c4; }
  .hist-player strong { white-space: nowrap; }
  .hist-street { margin-top: 10px; }
  .hist-street-title { color: #f1c40f; font-weight: bold; margin-bottom: 3px; }
  .hist-action { padding: 1px 0; }
  .hist-more { width: 100%; margin-top: 12px; padding: 10px; border: none; border-radius: 6px; background: #34495e; color: #ecf0f1; font-weight: bold; cursor: pointer; }
`;

if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default HistoryModal;
