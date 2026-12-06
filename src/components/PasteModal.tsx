import { useState } from 'react';
import { Modal } from './Modal.tsx';
import { IconClose } from './Icons.tsx';
import { useI18n } from '../i18n.tsx';

export function PasteModal({ initial, onShow, onClose }: { initial: string; onShow: (text: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(initial);
  return (
    <Modal onClose={onClose} label={t('paste.title')} className="paste-modal">
      <header className="paste-head">
        <h2>{t('paste.title')}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="×">
          <IconClose size={18} />
        </button>
      </header>
      <p className="muted">{t('paste.hint')}</p>
      <textarea
        autoFocus
        className="input textarea"
        rows={8}
        value={text}
        placeholder={'https://t.me/nft/PlushPepe-1\nDurovsCap-7\nLunar Snake #47377'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) onShow(text);
        }}
      />
      <button type="button" className="btn btn-primary btn-block" disabled={!text.trim()} onClick={() => onShow(text)}>
        {t('paste.show')}
      </button>
    </Modal>
  );
}
