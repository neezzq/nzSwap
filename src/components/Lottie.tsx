import { useEffect, useRef, useState } from 'react';

type LottiePlayer = typeof import('lottie-web').default;
let playerPromise: Promise<LottiePlayer> | null = null;
function loadPlayer() {
  playerPromise ??= import('lottie-web/build/player/lottie_light').then((m) => (m.default ?? m) as LottiePlayer);
  return playerPromise;
}

interface Props {
  /** Lottie JSON URL. */
  src: string;
  /** Static picture shown while loading and when animations are off. */
  poster: string;
  animate: boolean;
  alt: string;
  className?: string;
}

/** Plays a Lottie animation over a static poster; falls back to the poster. */
export function Lottie({ src, poster, animate, alt, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
    if (!animate || !box.current) return;
    let anim: ReturnType<LottiePlayer['loadAnimation']> | null = null;
    let cancelled = false;
    loadPlayer()
      .then((lottie) => {
        if (cancelled || !box.current) return;
        anim = lottie.loadAnimation({
          container: box.current,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          path: src,
          rendererSettings: { preserveAspectRatio: 'xMidYMid meet' },
        });
        anim.addEventListener('DOMLoaded', () => !cancelled && setReady(true));
        anim.addEventListener('data_failed', () => !cancelled && setReady(false));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      anim?.destroy();
    };
  }, [src, animate]);

  return (
    <div className={`lottie ${className ?? ''}`}>
      <img src={poster} alt={alt} draggable={false} style={{ opacity: ready ? 0 : 1 }} />
      {animate && <div ref={box} className="lottie-stage" />}
    </div>
  );
}
