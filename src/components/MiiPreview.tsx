import { useEffect, useRef, useState } from 'react';
import { disposeObjectTree } from '../games/core/GameLoop';
import { createMiiModel, type MiiModel } from '../miis/miiMesh';
import { createMiiStage, type MiiStage } from '../miis/miiStage';
import type { SiteMii } from '../miis/siteMii';
import { useLang } from '../i18n';

const WAVE_DELAY_MS = 900;
const WAVE_MS = 1600;

/** 3D preview of the draft; drag to rotate. Use one renderer per mount. */
export default function MiiPreview({ mii, greet = false }: { mii: SiteMii; greet?: boolean }) {
  const { tr } = useLang();
  const displayName = mii.name || tr('Você', 'You');
  const hostRef = useRef<HTMLDivElement>(null);
  const miiRef = useRef(mii);
  const rebuildRef = useRef<() => void>(() => {});
  const waveRef = useRef(0);
  const drawWaveRef = useRef<() => void>(() => {});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // The preview only redraws when the drag or a new draft asks for it.
    const stage: MiiStage | undefined = createMiiStage(host, { drag: true, animate: false });
    if (!stage) {
      setFailed(true);
      return;
    }
    let model: MiiModel | null = null;
    const rebuild = () => {
      if (model) {
        stage.content.remove(model.root);
        disposeObjectTree(model.root);
      }
      model = createMiiModel(miiRef.current, 256);
      // The stage turns its content group; keep the model neutral inside it.
      stage.content.add(model.root);
      model.wave(waveRef.current);
      stage.render();
    };
    drawWaveRef.current = () => {
      model?.wave(waveRef.current);
      stage.render();
    };
    rebuildRef.current = rebuild;
    rebuild();
    return () => {
      rebuildRef.current = () => {};
      drawWaveRef.current = () => {};
      stage.dispose();
    };
  }, []);

  useEffect(() => {
    miiRef.current = mii;
    rebuildRef.current();
  }, [mii]);

  // The greeting runs its own short frame loop; the preview stays on-demand otherwise.
  useEffect(() => {
    if (!greet) return;
    let frame = 0;
    let start = 0;
    const step = (now: number) => {
      start ||= now;
      waveRef.current = Math.min(1, (now - start) / WAVE_MS);
      drawWaveRef.current();
      if (waveRef.current < 1) frame = requestAnimationFrame(step);
    };
    const timer = window.setTimeout(() => {
      frame = requestAnimationFrame(step);
    }, WAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [greet]);

  return (
    <div
      ref={hostRef}
      className="mii-preview"
      role="img"
      aria-label={tr(`Prévia 3D do Kwi ${displayName}`, `3D preview of Kwi ${displayName}`)}
    >
      {failed && <p>{tr('Prévia 3D indisponível sem WebGL.', '3D preview needs WebGL.')}</p>}
    </div>
  );
}
