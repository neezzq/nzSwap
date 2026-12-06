import { useEffect, useState } from 'react';
import { Modal } from './Modal.tsx';
import { Scene } from './Scene.tsx';
import { Lottie } from './Lottie.tsx';
import { STATIC } from '../env.ts';
import { IconClose, IconExternal, IconLink, MarketIcon, TonIcon, marketLabel } from './Icons.tsx';
import { fetchNft, img } from '../api.ts';
import { useI18n } from '../i18n.tsx';
import { timeAgo } from './NftCard.tsx';
import type { GiftMeta, NftItem, Rates } from '../../shared/types.ts';

interface Props {
  item: NftItem;
  gift: GiftMeta | undefined;
  colors: Map<string, { centerColor: string; edgeColor: string; patternColor: string; textColor: string }>;
  rates: Rates | null;
  animate: boolean;
  onClose: () => void;
}

export function NftModal({ item: initial, gift, colors, rates, animate, onClose }: Props) {
  const { t, fmt } = useI18n();
  const [item, setItem] = useState<NftItem>(initial);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    fetchNft(initial.slug, c.signal)
      .then((full) => setItem({ ...full, listing: initial.listing ?? full.listing }))
      .catch(() => {})
      .finally(() => !c.signal.aborted && setLoading(false));
    return () => c.abort();
  }, [initial]);

  const backdrop = item.backdrop ? colors.get(item.backdrop.name) : undefined;
  const title = `${item.gift} #${fmt(item.num)}`;
  const tme = `https://t.me/nft/${item.slug}`;
  const l = item.listing;
  const usd = l && rates?.tonUsd ? l.priceTon * rates.tonUsd : null;

  const attr = (a: NftItem['model']) =>
    a ? (
      <>
        {a.name}
        {a.rarity != null && <mark>{a.rarity}%</mark>}
      </>
    ) : loading ? (
      <span className="muted">{t('nft.loading')}</span>
    ) : (
      <span className="muted">{t('nft.unknown')}</span>
    );

  let owner: React.ReactNode;
  if (item.owner?.kind === 'blockchain') owner = <span className="mono">{item.owner.address}</span>;
  else if (item.owner?.kind === 'account') owner = item.owner.name;
  else if (item.owner?.kind === 'hidden') owner = <span className="muted">{t('nft.hidden')}</span>;
  else if (STATIC) owner = <span className="muted small">{t('nft.ownerStatic')}</span>;
  else if (loading) owner = <span className="muted">{t('nft.loading')}</span>;
  else owner = <span className="muted small">{t('nft.ownerLater')}</span>;

  return (
    <Modal onClose={onClose} label={title} className="nft-modal">
      <button type="button" className="icon-button modal-close" onClick={onClose} aria-label="×">
        <IconClose size={20} />
      </button>
      <div className="nft-art">
        {animate && item.model && backdrop ? (
          <Scene gift={item.gift} model={item.model.name} symbol={item.symbol?.name} colors={backdrop} animate className="square" />
        ) : animate && !item.missing ? (
          <Lottie src={img.nftLottie(item.slug)} poster={img.nft(item.slug, 'large')} animate alt={title} className="nft-lottie" />
        ) : (
          <img src={img.nft(item.slug, 'large')} alt={title} />
        )}
      </div>
      <div className="nft-info">
        <h2>
          {title}
          {item.crafted && <span className="tag">{t('nft.crafted')}</span>}
        </h2>
        {item.missing ? (
          <p className="muted">{t('nft.missing')}</p>
        ) : (
          <table className="nft-table">
            <tbody>
              <tr>
                <th>{t('nft.owner')}</th>
                <td>{owner}</td>
              </tr>
              <tr>
                <th>{t('nft.model')}</th>
                <td>{attr(item.model)}</td>
              </tr>
              <tr>
                <th>{t('nft.backdrop')}</th>
                <td>{attr(item.backdrop)}</td>
              </tr>
              <tr>
                <th>{t('nft.symbol')}</th>
                <td>{attr(item.symbol)}</td>
              </tr>
              {gift?.issued != null && (
                <tr>
                  <th>{t('nft.issued')}</th>
                  <td>
                    {fmt(gift.issued)}
                    {gift.total != null && <span className="muted"> / {fmt(gift.total)}</span>}
                  </td>
                </tr>
              )}
              {l && (
                <tr>
                  <th>{t('nft.price')}</th>
                  <td>
                    <span className="price-inline">
                      <MarketIcon market={l.market} size={16} /> <TonIcon size={13} /> {fmt(l.priceTon, 2)}
                      {usd != null && <span className="muted"> · ${fmt(usd, 2)}</span>}
                    </span>
                    {l.listedAt && <span className="muted small"> · {timeAgo(l.listedAt, t)}</span>}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        {item.footer && <p className="nft-footer">{item.footer}</p>}
        <div className="nft-actions">
          <a className="btn btn-primary" href={tme} target="_blank" rel="noreferrer">
            {t('nft.openTelegram')}
            <IconExternal size={16} />
          </a>
          {l && (
            <a className="btn btn-ghost" href={l.url} target="_blank" rel="noreferrer">
              {t('nft.openMarket', { market: marketLabel(l.market) })}
            </a>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void navigator.clipboard?.writeText(tme).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            <IconLink size={16} />
            {copied ? t('nft.copied') : t('nft.copy')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
