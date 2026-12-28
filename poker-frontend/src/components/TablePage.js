import React, { useState, useEffect, useRef } from 'react';
import '../styles/table.css';
import '../styles/banners.css';

import { Card, cardKey } from './table/Card';
import TableFelt from './table/TableFelt';
import Seat from './table/Seat';
import BetChips from './table/BetChips';
import CommunityCards from './table/CommunityCards';
import PotDisplay from './table/PotDisplay';
import ActionBar from './table/ActionBar';
import PreActionBar from './table/PreActionBar';
import ShowMuckBar from './table/ShowMuckBar';
import GameLog from './table/GameLog';
import ChatPanel from './table/ChatPanel';
import HandBanners from './table/HandBanners';
import SettingsPanel from './table/SettingsPanel';
import ReactionPicker from './table/ReactionPicker';
import TeaFlight from './table/TeaFlight';
import TournamentBar from './table/TournamentBar';
import { getSeatPositions, assignSeats } from './table/seatLayout';
import { chipIcon, stackIcon } from '../utils/currency';
import { preActionKey, resolvePreAction } from '../utils/preAction';
import { handName, stateName } from '../utils/handName';
import HelpButton from './Help';
import { playSound } from '../utils/sounds';

const SETTING_LABELS = {
  smallBlind: 'Small Blind',
  bigBlind: 'Big Blind',
  minBuyIn: 'Min Buy-In',
  maxBuyIn: 'Max Buy-In',
  turnTimerDuration: 'Tur Süresi'
};

function TablePage({
  tableState, myCards, myHandRank, myComboCards, myInfo, onAction, onStartGame, onSit, onLeave, onGoLobby,
  tournamentNotice, seatInfo, onOpenTopUp, onCancelTopUp, onSitOut, onUseTimeBank,
  onRevealCards, onShowMuckDecision, revealMessages, activeProposal, voteResult,
  onProposeSettingChange, onVote, gameLog, chatMessages, onSendChat, onOpenTreat, teaAnims, avatarVersion,
  reactions = {}, onSendReaction, badgeNotices
}) {
  const [timeLeft, setTimeLeft] = useState(0);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  // Log/sohbet paneli aç/kapa tercihi localStorage'da hatırlanır (bkz. poker_muted deseni)
  const [showLog, setShowLog] = useState(() => localStorage.getItem('poker_showlog') === '1');
  const [showChat, setShowChat] = useState(() => localStorage.getItem('poker_showchat') === '1');
  const [preAction, setPreAction] = useState(null); // ⏩ bkz. utils/preAction
  const [chatUnread, setChatUnread] = useState(0);
  const seenChatLenRef = useRef((chatMessages || []).length);
  // Uçan çay koordinatları bu sahne (stage) elemanına göre ölçülür
  const stageRef = useRef(null);

  // Güvenli veri okuma
  const turnEndTime = tableState?.turnEndTime || null;
  const players = tableState?.players || [];
  const communityCards = tableState?.communityCards || [];
  const winners = tableState?.winners || [];
  const gameState = tableState?.gameState || 'waiting';
  const pot = tableState?.pot || 0;
  const currentTurnIndex = tableState?.currentTurnIndex ?? -1;
  const safeMyCards = myCards || [];
  // Elimizdeki kombinasyonu oluşturan kartların anahtar kümesi (kartlar deste genelinde
  // benzersiz olduğundan bu anahtarlar yalnızca kendi kartlarımıza + ilgili board kartlarına eşleşir).
  const comboSet = new Set(myComboCards || []);
  const isCombo = (c) => comboSet.has(cardKey(c));
  const settings = tableState?.settings || {};
  const maxPlayers = tableState?.maxPlayers || Math.max(2, players.length);
  const chipEmoji = stackIcon(tableState); // Sit & Go → 🪙, turnuva çipi masası → 💎, normal → 🍪
  const tournament = tableState?.tournament || null; // yalnız Sit & Go masalarında dolu
  const tourRunning = tournament?.status === 'running';

  // Oyuncu durumu
  const myPlayer = players.find(p => p.id === myInfo?.id);
  const amISitting = !!myPlayer;
  const myIndex = players.findIndex(p => p.id === myInfo?.id);
  const currentPlayer = players[currentTurnIndex];
  const isGameActive = !['waiting', 'finished', 'showdown'].includes(gameState);
  const isMyTurn = amISitting && currentPlayer?.id === myInfo?.id && isGameActive;

  // Bahis matematiği (sunucudan gelen betToMatch/minRaiseTo esas)
  const activePlayers = players.filter(p => p.status !== 'folded');
  const maxBetOnTable = activePlayers.length > 0 ? Math.max(0, ...activePlayers.map(p => p.currentBet)) : 0;
  const betToMatch = tableState?.betToMatch ?? maxBetOnTable;
  const callAmount = amISitting ? Math.max(0, betToMatch - (myPlayer?.currentBet || 0)) : 0;
  const minRaiseTo = tableState?.minRaiseTo ?? (betToMatch + (settings.bigBlind || 20));
  const maxRaiseTo = (myPlayer?.currentBet || 0) + (myPlayer?.chips || 0);
  const raiseStep = settings.smallBlind || 10;
  const turnDuration = Math.round((tableState?.turnDuration || settings.turnTimerDuration || 30000) / 1000);

  // El sonu "göster/gösterme" penceresi (herkese aynı anda)
  const showMuckDeciders = tableState?.showMuckDeciders ?? [];
  const isMyShowMuck = amISitting && gameState === 'finished' && showMuckDeciders.includes(myInfo?.id);

  // ⏩ Ön seçim: sıra bana gelince işaretlediğim hamleyi kendiliğinden gönder
  const streetKey = preActionKey(tableState?.handNumber, gameState);
  const plannedAction = resolvePreAction(preAction, { key: streetKey, callAmount });
  const autoAction = isMyTurn ? plannedAction : null;
  const canPreAct = isGameActive && currentTurnIndex >= 0 && !isMyTurn && myPlayer?.status === 'playing' &&
    players.some(p => p.id !== myInfo?.id && p.status === 'playing');
  const onActionRef = useRef(onAction);
  useEffect(() => { onActionRef.current = onAction; });
  useEffect(() => {
    if (!autoAction) return;
    onActionRef.current(autoAction);
    // Hamle sunucuya ulaşmazsa oyuncu düğmesiz kalmasın
    const fallback = setTimeout(() => setPreAction(null), 1500);
    return () => clearTimeout(fallback);
  }, [autoAction]);
  // Sıram geçince seçim tüketilmiş sayılır
  useEffect(() => {
    if (isMyTurn) return () => setPreAction(null);
  }, [isMyTurn]);

  // 🔔 Karar bekleniyor: bir kez ses + titreşim, sekme başlığında uyarı (ön seçim varsa gerekmez)
  const needsMe = (isMyTurn && !autoAction) || isMyShowMuck;
  useEffect(() => {
    if (!needsMe) return;
    playSound('turn');
    if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
    const title = document.title;
    document.title = '🔴 Sıra sende! · Poker';
    return () => { document.title = title; };
  }, [needsMe]);

  // Zamanlayıcı
  useEffect(() => {
    if (!turnEndTime) { setTimeLeft(0); return; }
    const update = () => setTimeLeft(Math.max(0, Math.floor((turnEndTime - Date.now()) / 1000)));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [turnEndTime]);

  // Log/sohbet paneli tercihlerini kalıcı yap
  useEffect(() => {
    localStorage.setItem('poker_showlog', showLog ? '1' : '0');
  }, [showLog]);
  useEffect(() => {
    localStorage.setItem('poker_showchat', showChat ? '1' : '0');
  }, [showChat]);

  // Sohbet kapalıyken gelen mesajları okunmamış say; açıkken sıfırla
  useEffect(() => {
    const len = (chatMessages || []).length;
    if (showChat) {
      seenChatLenRef.current = len;
      setChatUnread(0);
    } else if (len > seenChatLenRef.current) {
      setChatUnread(len - seenChatLenRef.current);
    }
  }, [chatMessages, showChat]);

  // Erken çıkış
  if (!tableState || !myInfo) {
    return <div className="app"><h1>Masa Yükleniyor...</h1></div>;
  }

  // "Ayrılıyor" durumu: aktif elde tur sonu (pendingLeave) veya oyun sonu "Ayrıldı" (left).
  const isPendingLeave = myPlayer?.pendingLeave || myPlayer?.left;
  // Ayar önerisi her an yapılabilir; el sürerken kabul edilen blind'lar sıradaki elde geçerli olur.
  const canChangeSettings = amISitting && !tournament;

  // Çip ekleme / mola
  const bankChips = seatInfo?.bankChips || 0;
  const pendingTopUp = seatInfo?.pendingTopUp || 0;
  const amSitOut = !!myPlayer?.sitOut;
  // Çipim bitti ve elde değilim (all-in iken yığın 0 görünür, o sayılmaz)
  const amBusted = amISitting && myPlayer.chips === 0 && !(isGameActive && myPlayer.status === 'all-in');
  const playableCount = players.filter(p => p.chips > 0 && !p.sitOut).length;

  // Oturma kuyruğu: masa doluyken oturmak isteyenler burada bekler.
  const queue = tableState?.queue || [];
  const amQueued = !!myInfo && queue.some(q => q.id === myInfo.id);
  const myQueuePos = amQueued ? queue.findIndex(q => q.id === myInfo.id) + 1 : 0;
  const isFull = players.length >= maxPlayers;

  // Koltuk yerleşimi (kendine döndürme: benim koltuğum hep alt-orta)
  const positions = getSeatPositions(maxPlayers);
  const seats = assignSeats(players, maxPlayers, myIndex);

  // Reveal buton görünürlüğü
  const canReveal = isGameActive && myPlayer && safeMyCards.length > 0;

  const sideOpen = showLog || showChat;

  return (
    <div className={`pk-table-page${sideOpen ? ' side-open' : ''}`}>
      <div className="pk-stage-wrap">
        <HandBanners
          gameState={gameState}
          winners={winners}
          results={tableState.results || []}
          chipIcon={chipEmoji}
          isPendingLeave={isPendingLeave}
          revealMessages={revealMessages}
          badgeNotices={badgeNotices}
          activeProposal={activeProposal}
          amISitting={amISitting}
          myInfo={myInfo}
          players={players}
          voteResult={voteResult}
          onVote={onVote}
          settingLabels={SETTING_LABELS}
        />

        <div className="pk-table-head">
          <span>Masa #{tableState.id}</span>
          <span className="state">{stateName(gameState)}</span>
          <HelpButton />
        </div>

        {tournament && (
          <TournamentBar
            tournament={tournament}
            settings={settings}
            maxPlayers={maxPlayers}
            prizeIcon={chipIcon(settings.type)}
            notice={tournamentNotice}
          />
        )}

        <div className="pk-table-stage" ref={stageRef}>
          <TableFelt>
            <div className="pk-center">
              <PotDisplay pot={pot} chipIcon={chipEmoji} />
              <CommunityCards cards={communityCards} highlightKeys={comboSet} />
            </div>
          </TableFelt>

          {seats.map((p, slot) => (
            <React.Fragment key={slot}>
              <Seat
                position={positions[slot]}
                player={p}
                isMe={!!p && p.id === myInfo.id}
                isMyId={!!p && p.id === myInfo.id}
                isCurrentTurn={!!p && ((currentPlayer?.id === p.id && isGameActive) ||
                  (gameState === 'finished' && showMuckDeciders.includes(p.id)))}
                timeLeft={timeLeft}
                turnDuration={!!p && gameState === 'finished' && showMuckDeciders.includes(p.id) ? (tableState.showMuckDuration || 8000) / 1000 : turnDuration}
                gameState={gameState}
                faceCards={p && p.id === myInfo.id ? safeMyCards : (p ? p.cards : [])}
                highlightKeys={comboSet}
                isWinner={gameState === 'finished' && !!p && winners.includes(p.username)}
                avatarVersion={p && p.id === myInfo.id ? avatarVersion : undefined}
                chipIcon={chipEmoji}
                reaction={p ? reactions[p.id] : null}
                onOpenTreat={onOpenTreat}
                treat={p && !(teaAnims || []).some(t => t.toId === p.id) ? (p.treat || null) : null}
              />
              {p && <BetChips position={positions[slot]} amount={p.currentBet} />}
            </React.Fragment>
          ))}

          {/* 🍵 Uçan çaylar: gönderen koltuğundan alıcının ➕ butonuna (koltuklar arası katman) */}
          <div className="pk-tea-layer" aria-hidden="true">
            {(teaAnims || []).map(t => <TeaFlight key={t.id} anim={t} stageRef={stageRef} />)}
          </div>
        </div>
      </div>

      <div className="pk-bottom">
        {/* Kendi elin: rank + kart açma */}
        {amISitting ? (
          <div className="pk-myhand">
            <span className="pk-myhand-label">ELİNİZ</span>
            {amBusted ? (
              <span className="pk-myhand-waiting">
                {tournament
                  ? 'Fişiniz bitti.'
                  : bankChips > 0
                  ? 'Çipiniz bitti. Oyuna dönmek için çip ekleyin.'
                  : 'Çipiniz bitti ve kasanız boş.'}
              </span>
            ) : amSitOut && !safeMyCards.length ? (
              <span className="pk-myhand-waiting">☕ Moladasınız. Koltuğunuz en fazla 10 dakika ayrılır.</span>
            ) : gameState === 'waiting' ? (
              <span className="pk-myhand-waiting">{tournament ? 'Kaydınız alındı. Turnuvanın başlaması bekleniyor…' : 'Oyunun başlaması bekleniyor…'}</span>
            ) : safeMyCards.length > 0 ? (
              <>
                <div className="pk-myhand-cards">
                  {safeMyCards.map((c, i) => <Card key={i} card={c} size="sm" highlight={isCombo(c)} />)}
                </div>
                {myHandRank && <span className="pk-myhand-rank">🎯 {handName(myHandRank)}</span>}
                {canReveal && (
                  <div className="pk-reveal-buttons">
                    {!myPlayer.revealedIndices?.includes(0) && safeMyCards[0] && (
                      <button className="pk-btn-reveal" onClick={() => onRevealCards([0])}>👁 1. Kart</button>
                    )}
                    {!myPlayer.revealedIndices?.includes(1) && safeMyCards[1] && (
                      <button className="pk-btn-reveal" onClick={() => onRevealCards([1])}>👁 2. Kart</button>
                    )}
                    {!myPlayer.revealedIndices?.includes(0) && !myPlayer.revealedIndices?.includes(1) && safeMyCards.length === 2 && (
                      <button className="pk-btn-reveal" onClick={() => onRevealCards([0, 1])}>👁 İkisi</button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <span className="pk-myhand-waiting">Kart dağıtılmadı</span>
            )}
          </div>
        ) : (
          <div className="pk-spectator">
            👀 Şu an izleyicisiniz
            {amQueued && (
              <span className="pk-queue-note"> · ⏳ Oturma sırasındasınız (sıra #{myQueuePos}/{queue.length})</span>
            )}
          </div>
        )}

        {/* El sonu: kart göster/gösterme kararı (sıra bende) */}
        {isMyShowMuck && (
          <ShowMuckBar onDecision={onShowMuckDecision} timeLeft={timeLeft} />
        )}

        {/* Aksiyon çubuğu (sıra bende) */}
        {isMyTurn && !autoAction && (
          <ActionBar
            onAction={onAction}
            callAmount={callAmount}
            betToMatch={betToMatch}
            myChips={myPlayer.chips}
            minRaiseTo={minRaiseTo}
            maxRaiseTo={maxRaiseTo}
            raiseStep={raiseStep}
            pot={pot}
            timeLeft={timeLeft}
            turnDuration={turnDuration}
            timeBank={myPlayer.timeBank}
            onUseTimeBank={onUseTimeBank}
          />
        )}

        {/* Ön seçim (sıra başkasında) */}
        {canPreAct && (
          <PreActionBar
            selected={plannedAction ? preAction.type : null}
            onSelect={(type) => setPreAction(type && { type, key: streetKey, callAmount })}
            callAmount={callAmount}
            myChips={myPlayer.chips}
          />
        )}

        {/* Kontroller */}
        <div className="pk-controls">
          {/* Oturma: boş koltuk varsa oyun sürerken bile hemen otur; masa doluysa sıraya gir. */}
          {tournament && !amISitting && !tourRunning && !isFull && (
            <button className="pk-ctrl-btn sit" onClick={onSit} disabled={tournament.status !== 'registering'}>
              🏆 Kaydol ({tournament.entryFee} {chipIcon(settings.type)})
            </button>
          )}
          {!tournament && !amISitting && !amQueued && (
            <button className="pk-ctrl-btn sit" onClick={onSit}>
              {isFull ? '⏳ Oturma Sırasına Gir' : '🪑 Masaya Otur'}
            </button>
          )}
          {!amISitting && amQueued && (
            <button className="pk-ctrl-btn pending" onClick={onLeave}>
              ❌ Sıradan Çık (#{myQueuePos})
            </button>
          )}
          {amISitting && (
            <button className={`pk-ctrl-btn ${isPendingLeave ? 'pending' : 'leave'}`} onClick={onLeave}>
              {isPendingLeave
                ? (myPlayer?.left ? '↩️ Masada Kal' : '🔄 Ayrılmayı İptal Et')
                : tourRunning ? '🏳️ Turnuvadan Çekil' : tournament ? '↩️ Kaydı İptal Et' : '👋 Masadan Kalk'}
            </button>
          )}
          {amISitting && !tournament && !myPlayer.left && (pendingTopUp > 0 ? (
            <button className="pk-ctrl-btn pending" onClick={onCancelTopUp} title="El bitince masaya eklenecek">
              ❌ +{pendingTopUp} {chipEmoji} Eklemeyi İptal Et
            </button>
          ) : bankChips > 0 && (
            <button className={`pk-ctrl-btn topup ${amBusted ? 'urgent' : ''}`} onClick={onOpenTopUp}
              title={`Kasanızda ${bankChips} çip var`}>
              ➕ Çip Ekle
            </button>
          ))}
          {amISitting && !tournament && !myPlayer.left && (
            <button className={`pk-ctrl-btn ${amSitOut ? 'start' : 'sitout'}`} onClick={() => onSitOut(!amSitOut)}
              title={amSitOut ? 'Sıradaki elden itibaren kart alırsınız' : 'Koltuğunuzu koruyarak sıradaki elleri atlayın'}>
              {amSitOut ? '▶️ Oyuna Dön' : '☕ Mola Ver'}
            </button>
          )}
          {amISitting && gameState === 'waiting' && playableCount >= 2 && (
            <button className="pk-ctrl-btn start" onClick={onStartGame} disabled={tournament?.status === 'starting'}>
              {tournament ? '🏆 Turnuvayı Başlat' : '🎲 Oyunu Başlat'}
            </button>
          )}
          {canChangeSettings && !activeProposal && (
            <button className="pk-ctrl-btn settings" onClick={() => setShowSettingsPanel(s => !s)}>
              {showSettingsPanel ? 'Paneli Kapat' : '⚙️ Masa Ayarları'}
            </button>
          )}
          {amISitting && !myPlayer.left && <ReactionPicker onSend={onSendReaction} />}
          <button className={`pk-ctrl-btn log ${showLog ? 'active' : ''}`} onClick={() => setShowLog(s => !s)}>
            {showLog ? '📜 Logu Gizle' : '📜 Oyun Akışı'}
          </button>
          <button className={`pk-ctrl-btn chat ${showChat ? 'active' : ''}`} onClick={() => setShowChat(s => !s)}>
            {showChat ? '💬 Sohbeti Gizle' : '💬 Sohbet'}
            {!showChat && chatUnread > 0 && (
              <span className="pk-chat-badge">{chatUnread > 9 ? '9+' : chatUnread}</span>
            )}
          </button>
          <button className="pk-ctrl-btn lobby" onClick={onGoLobby}
            title={amISitting && isGameActive ? 'El bitince masadan ayrılırsınız' : 'Lobiye dön'}>
            🏠 Lobiye Dön
          </button>
        </div>

        {showSettingsPanel && canChangeSettings && !activeProposal && (
          <SettingsPanel
            settings={settings}
            settingLabels={SETTING_LABELS}
            onProposeSettingChange={onProposeSettingChange}
            onClose={() => setShowSettingsPanel(false)}
          />
        )}
      </div>

      {sideOpen && (
        <div className="pk-side">
          {showLog && <GameLog entries={gameLog || []} onClose={() => setShowLog(false)} />}
          {showChat && (
            <ChatPanel
              messages={chatMessages || []}
              myId={myInfo?.id}
              onSend={onSendChat}
              onClose={() => setShowChat(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default TablePage;
