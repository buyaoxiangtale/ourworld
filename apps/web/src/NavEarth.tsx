import { useEffect, useRef, useState } from 'react';
import { NavPlanet } from './NavPlanet';

export function NavEarth({ animated, active }: { animated: boolean; active: boolean }) {
  const host = useRef<HTMLSpanElement>(null);
  const fallback = useRef<HTMLSpanElement>(null);
  const update = useRef<(active: boolean) => void>(undefined);
  const [started, setStarted] = useState(false);
  const playing = useRef(false);
  playing.current = animated && active;

  useEffect(() => {
    if (animated && active) setStarted(true);
    update.current?.(animated && active);
  }, [animated, active]);

  useEffect(() => {
    if (!started) return;
    const surface = host.current;
    const atlas = fallback.current;
    if (!surface || !atlas) return;
    const lifetime = new AbortController();
    void import('../../../packages/globe/src/mount-miniature').then(({ mountMiniature }) => {
      if (!lifetime.signal.aborted) {
        return mountMiniature(surface, atlas, new URL('/globe/textures/', location.href), lifetime.signal);
      }
    }).then(setActive => {
      if (lifetime.signal.aborted || !setActive) return;
      update.current = setActive;
      setActive(playing.current);
    }).catch(() => { /* Keep the existing icon if WebGL is unavailable. */ });
    return () => {
      update.current = undefined;
      lifetime.abort();
    };
  }, [started]);

  return <span ref={host} className="nav-earth" aria-hidden="true">
    <NavPlanet kind="earth" animated={animated && active} elementRef={fallback} />
  </span>;
}
