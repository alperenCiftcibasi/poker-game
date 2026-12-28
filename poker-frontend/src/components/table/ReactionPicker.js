import React, { useState } from 'react';
import { REACTIONS } from '../../reactions';

// 😀 Hızlı emoji düğmesi: seçilen emoji herkeste koltuğumun üstünde birkaç saniye görünür.
function ReactionPicker({ onSend }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pk-reaction-picker" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      <button className={`pk-ctrl-btn reaction ${open ? 'active' : ''}`} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        😀 Emoji
      </button>
      {open && (
        <div className="pk-reaction-list">
          {REACTIONS.map(emoji => (
            <button key={emoji} onClick={() => { onSend(emoji); setOpen(false); }} aria-label={`${emoji} gönder`}>{emoji}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export default ReactionPicker;
