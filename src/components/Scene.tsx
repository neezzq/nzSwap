import { useId } from 'react';
import { img } from '../api.ts';
import { Lottie } from './Lottie.tsx';

/** Pattern layout of Telegram's gift preview (420×280): x, y, scale, opacity. */
const PATTERN: [number, number, number, number][] = [
  [140.58, 13.79, 0.3, 0.21],
  [249.47, 13.79, 0.3, 0.21],
  [291.85, 102.79, 0.3, 0.22],
  [98.19, 102.79, 0.3, 0.22],
  [276.26, 176.2, 0.277, 0.22],
  [196.14, 188.64, 0.277, 0.12],
  [116.03, 176.2, 0.277, 0.22],
  [355.1, 79.33, 0.2247, 0.19],
  [292.1, 52.12, 0.2247, 0.26],
  [334.1, 17.53, 0.2247, 0.15],
  [198.77, -5.79, 0.2247, 0.15],
  [63.43, 17.53, 0.2247, 0.15],
  [105.43, 52.12, 0.2247, 0.26],
  [42.43, 79.33, 0.2247, 0.17],
  [72.77, 155.89, 0.2247, 0.17],
  [49.43, 205.64, 0.2247, 0.1],
  [344.21, 205.64, 0.2247, 0.1],
  [337.21, 155.89, 0.2247, 0.15],
];

export interface SceneColors {
  centerColor: string;
  edgeColor: string;
  patternColor: string;
  textColor: string;
}

const NEUTRAL: SceneColors = {
  centerColor: '#3d424b',
  edgeColor: '#24272e',
  patternColor: '#000000',
  textColor: '#a9abad',
};

interface Props {
  gift?: string;
  model?: string;
  symbol?: string;
  colors?: SceneColors | null;
  title?: string;
  subtitle?: string;
  animate: boolean;
  className?: string;
}

/** Gift preview: backdrop gradient, tinted pattern ring and the (animated) model. */
export function Scene({ gift, model, symbol, colors, title, subtitle, animate, className }: Props) {
  const id = useId().replace(/:/g, '');
  const c = colors ?? NEUTRAL;
  const symbolUrl = gift && symbol ? img.symbol(gift, symbol, 128) : null;
  const modelPoster = gift ? (model ? img.model(gift, model, 512) : img.original(gift, 512)) : null;
  const modelLottie = gift ? (model ? img.modelLottie(gift, model) : img.originalLottie(gift)) : null;

  return (
    <div className={`scene ${className ?? ''}`}>
      <svg viewBox="0 0 420 280" preserveAspectRatio="xMidYMid slice" className="scene-bg" aria-hidden="true">
        <defs>
          <radialGradient id={`g${id}`} cx="50%" cy="45%" r="70%" gradientTransform="translate(0.5,0.45) scale(0.6667,1) translate(-0.5,-0.45)">
            <stop offset="0%" stopColor={c.centerColor} />
            <stop offset="100%" stopColor={c.edgeColor} />
          </radialGradient>
          <filter id={`f${id}`}>
            <feFlood floodColor={c.patternColor} />
            <feComposite in2="SourceGraphic" operator="in" />
          </filter>
        </defs>
        <rect width="420" height="280" fill={`url(#g${id})`} />
        {symbolUrl && (
          <g filter={`url(#f${id})`}>
            {PATTERN.map(([x, y, s, o], i) => (
              <image key={i} href={symbolUrl} x={x} y={y} width={100 * s} height={100 * s} opacity={o} />
            ))}
          </g>
        )}
      </svg>
      {modelPoster && modelLottie && (
        <Lottie className="scene-model" src={modelLottie} poster={modelPoster} animate={animate} alt={model ?? gift ?? ''} />
      )}
      {(title || subtitle) && (
        <div className="scene-caption">
          {title && <div className="scene-title">{title}</div>}
          {subtitle && (
            <div className="scene-subtitle" style={{ color: c.textColor }}>
              {subtitle}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
