import { Modal, Toggle } from './Modal.tsx';
import { IconClose, IconGear, IconGlobe, IconMoon, IconPause, IconSun, IconCheck } from './Icons.tsx';
import { useI18n, browserLang, type Lang } from '../i18n.tsx';
import type { Settings } from '../settings.ts';

interface Props {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

const LANGS: { id: Lang; name: string; flag: string }[] = [
  { id: 'ru', name: 'Русский', flag: '🇷🇺' },
  { id: 'en', name: 'English', flag: '🇬🇧' },
];

function ThemeArt({ light }: { light: boolean }) {
  return (
    <span className={`theme-art ${light ? 'light' : 'dark'}`} aria-hidden="true">
      <span className="ta-bar" />
      <span className="ta-dots">
        <i />
        <i />
      </span>
      <span className="ta-tiles">
        <i />
        <i />
        <i />
      </span>
      <span className="ta-pager">
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

export function SettingsModal({ settings, onChange, onClose }: Props) {
  const { t, lang } = useI18n();
  const current = LANGS.find((l) => l.id === lang)!;
  const nextLang = LANGS.find((l) => l.id !== lang)!;

  return (
    <Modal onClose={onClose} label={t('app.settings')} className="settings-modal">
      <header className="settings-head">
        <span className="settings-badge">
          <IconGear size={22} />
        </span>
        <div>
          <h2>{t('app.settings')}</h2>
          <p>{t('settings.subtitle')}</p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="×">
          <IconClose size={18} />
        </button>
      </header>

      <h3 className="settings-label">{t('settings.language')}</h3>
      <button
        type="button"
        className="settings-tile lang-tile"
        onClick={() => onChange({ lang: nextLang.id === browserLang() ? null : nextLang.id })}
      >
        <span className="tile-icon">
          <IconGlobe size={20} />
        </span>
        <span className="tile-text">
          <strong>{current.name}</strong>
          <small>{settings.lang == null ? t('settings.browser') : current.id.toUpperCase()}</small>
        </span>
        <span className="flag">{current.flag}</span>
        <span className="muted">⇄ {nextLang.name}</span>
      </button>

      <h3 className="settings-label">{t('settings.theme')}</h3>
      <div className="theme-grid">
        {(['light', 'dark'] as const).map((th) => (
          <button
            key={th}
            type="button"
            className={`theme-card ${settings.theme === th ? 'on' : ''}`}
            onClick={() => onChange({ theme: th })}
            aria-pressed={settings.theme === th}
          >
            <ThemeArt light={th === 'light'} />
            <span className="theme-name">
              {th === 'light' ? <IconSun size={16} /> : <IconMoon size={16} />}
              {th === 'light' ? t('settings.light') : t('settings.dark')}
              <span className={`radio ${settings.theme === th ? 'on' : ''}`}>{settings.theme === th && <IconCheck size={12} />}</span>
            </span>
          </button>
        ))}
      </div>

      <h3 className="settings-label">{t('settings.animations')}</h3>
      <div className="settings-tile">
        <span className="tile-icon">
          <IconPause size={20} />
        </span>
        <span className="tile-text">
          <strong>{t('settings.noAnim')}</strong>
          <small>{t('settings.noAnimHint')}</small>
        </span>
        <Toggle checked={settings.noAnimations} onChange={(v) => onChange({ noAnimations: v })} label={t('settings.noAnim')} />
      </div>

      <p className="settings-foot">{t('settings.saved')}</p>
    </Modal>
  );
}
