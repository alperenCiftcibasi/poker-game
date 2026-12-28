import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MiniCard } from './table/Card';

const SUITS = { h: 'hearts', d: 'diamonds', c: 'clubs', s: 'spades' };
const parse = (codes) => codes.split(' ').map(code => ({ rank: code[0], suit: SUITS[code[1]] }));

// Güçlüden zayıfa. main: eli oluşturan kart sayısı (kalanlar soluk görünür)
const HANDS = [
  { name: 'Floş royal', english: 'Royal flush', cards: 'As Ks Qs Js Ts', main: 5, text: '10’dan As’a, hepsi aynı renk' },
  { name: 'Sıralı renk', english: 'Straight flush', cards: '9h 8h 7h 6h 5h', main: 5, text: 'Sıralı beş kart, hepsi aynı renk' },
  { name: 'Kare', english: 'Four of a kind', cards: 'Qs Qh Qd Qc 7s', main: 4, text: 'Aynı değerde dört kart' },
  { name: 'Full', english: 'Full house', cards: 'Ts Th Td 4c 4s', main: 5, text: 'Bir üçlü ve bir çift' },
  { name: 'Renk', english: 'Flush', cards: 'Ad Jd 8d 6d 2d', main: 5, text: 'Aynı renkten beş kart, sıra gerekmez' },
  { name: 'Kent', english: 'Straight', cards: '8s 7h 6d 5c 4s', main: 5, text: 'Sıralı beş kart. As, 5’in altına da gelebilir' },
  { name: 'Üçlü', english: 'Three of a kind', cards: 'Js Jh Jd 9c 3s', main: 3, text: 'Aynı değerde üç kart' },
  { name: 'İki çift', english: 'Two pair', cards: 'Ks Kh 5d 5c 8s', main: 4, text: 'İki ayrı çift' },
  { name: 'Çift', english: 'Pair', cards: 'As Ah Td 7c 2s', main: 2, text: 'Aynı değerde iki kart' },
  { name: 'En yüksek kart', english: 'High card', cards: 'As Jh 8d 6c 3s', main: 1, text: 'Hiçbiri yoksa en büyük kart' }
];

const STEPS = [
  ['Kartlar', 'Herkese yalnız kendisinin gördüğü iki kart dağıtılır. Dealer’ın solundaki iki kişi zorunlu bahis koyar: küçük (SB) ve büyük blind (BB).'],
  ['Flop', 'İlk bahis turundan sonra masaya üç ortak kart açılır.'],
  ['Turn ve river', 'Birer bahis turu arayla dördüncü ve beşinci ortak kart gelir.'],
  ['Kart açma', 'Kalanlar yedi karttan en iyi beşlisini yapar, güçlü olan potu alır. Herkes çekilirse son kalan kart göstermeden kazanır.']
];

const ACTIONS = [
  ['Fold', 'Çekil. O ana kadar koyduğun çipler potta kalır.'],
  ['Check', 'Bahis yoksa sırayı çip koymadan geç.'],
  ['Call', 'Önündeki bahsi gör, aynı miktarı koy.'],
  ['Raise', 'Bahsi yükselt. Diğerleri görmek, yükseltmek ya da çekilmek zorunda.'],
  ['All-in', 'Bütün çipini koy. Çipin yetmese de elde kalırsın; yalnız karşıladığın kadar pota ortak olursun.']
];

const TABLE_NOTES = [
  'Süren dolarsa bahis yoksa sıra geçer, bahis varsa elin çekilir. Ek süre hakkın varsa sıra sendeyken kullanabilirsin.',
  'Sıra sana gelmeden hamleni önceden işaretleyebilirsin.',
  'All-in’de masaya gelecek kart kaldıysa elde kalanların kartları açılır ve kazanma yüzdeleri görünür.',
  'Mola verirsen koltuğun en fazla 10 dakika senin için ayrılır.',
  'Normal çipin 3000’in altındaysa her gece 00:00’da 3000’e tamamlanır.',
  'Sit & Go’da giriş ücreti turnuva başlarken alınır. Masadaki fişler (🪙) para değildir, ödülü sıralaman belirler.'
];

function HelpModal({ onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-label="Nasıl oynanır" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>❔ Nasıl Oynanır</h2>
          <button className="modal-close-btn" onClick={onClose} aria-label="Kapat" autoFocus>✕</button>
        </div>
        <div className="help-body">
          <h3>El sıralaması (güçlüden zayıfa)</h3>
          <ol className="help-hands">
            {HANDS.map(h => (
              <li key={h.name}>
                <span className="help-cards">
                  {parse(h.cards).map((c, i) => <span key={i} className={i < h.main ? '' : 'faded'}><MiniCard card={c} /></span>)}
                </span>
                <span><strong>{h.name}</strong> <em>({h.english})</em><small>{h.text}</small></span>
              </li>
            ))}
          </ol>
          <p>Eller aynıysa kart değerleri yüksek olan kazanır, o da eşitse pot bölünür.</p>

          <h3>Bir elin akışı</h3>
          <dl>{STEPS.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>

          <h3>Hamleler</h3>
          <dl>{ACTIONS.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>

          <h3>Bu masalarda</h3>
          <ul>{TABLE_NOTES.map(note => <li key={note}>{note}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}

// "?" düğmesi + yardım penceresi. Pencere body'ye çizilir ki masanın katmanları altında kalmasın.
function HelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="help-btn" onClick={() => setOpen(true)} title="Nasıl oynanır" aria-label="Nasıl oynanır">?</button>
      {open && createPortal(<HelpModal onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const styles = `
  .help-btn { width: 32px; height: 32px; padding: 0; border: 1px solid rgba(255,255,255,0.4); border-radius: 50%; background: #34495e; color: #fff; font-size: 17px; font-weight: bold; line-height: 1; cursor: pointer; }
  .help-btn:hover { background: #2980b9; }
  .help-body { padding: 4px 20px 24px; max-height: calc(80vh - 80px); overflow-y: auto; color: #ecf0f1; font-size: 15px; line-height: 1.5; text-align: left; }
  .help-body h3 { margin: 18px 0 8px; color: #f1c40f; font-size: 17px; }
  .help-body small { display: block; color: #bdc3c7; font-size: 13px; }
  .help-body em { color: #a9b7c4; font-size: 13px; font-style: normal; }
  .help-hands { margin: 0; padding: 0; list-style: none; }
  .help-hands li { display: flex; align-items: center; gap: 12px; padding: 7px 0; border-bottom: 1px solid rgba(255,255,255,0.08); }
  .help-cards { flex: none; display: flex; gap: 2px; }
  .help-cards .faded { opacity: 0.4; }
  .help-body dl { margin: 0; }
  .help-body dl > div { padding: 5px 0; }
  .help-body dt { font-weight: bold; }
  .help-body dd { margin: 0; color: #d5dde3; }
  .help-body ul { margin: 0; padding-left: 20px; color: #d5dde3; }
  .help-body ul li { padding: 3px 0; }
  @media (max-width: 480px) { .help-hands li { flex-direction: column; align-items: flex-start; gap: 4px; } }
`;

if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

export default HelpButton;
