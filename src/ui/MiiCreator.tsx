import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { FACE_SLIDERS, FACE_STYLES } from '../miis/faceLabels';
import { createMiiHeadModel } from '../mii/miiHeadModel';
import {
  EYE_PALETTE,
  GLASSES_PALETTE,
  HAIR_PALETTE,
  LIP_PALETTE,
  SKIN_PALETTE,
  cssColor,
  generateMiiFromSeed,
  loadPlayerMii,
  normalizeMiiFaceSpec,
  savePlayerMii,
  type MiiFaceSpec,
} from '../mii/miiSpec';
import { disposeObjectTree } from '../games/core/GameLoop';
import { createMiiStage } from '../miis/miiStage';
import { useLang, type Lang } from '../i18n';

type Tab = 'face' | 'hair' | 'eyes' | 'brows' | 'nose' | 'mouth' | 'glasses';

type FaceStyleKey = (typeof FACE_STYLES)[number][0];

const TABS: { id: Tab; style: FaceStyleKey }[] = [
  { id: 'face', style: 'head' },
  { id: 'hair', style: 'hair' },
  { id: 'eyes', style: 'eyes' },
  { id: 'brows', style: 'brows' },
  { id: 'nose', style: 'nose' },
  { id: 'mouth', style: 'mouth' },
  { id: 'glasses', style: 'glasses' },
];

function faceStyleText(style: FaceStyleKey, language: Lang) {
  const entry = FACE_STYLES.find(([key]) => key === style);
  return entry
    ? { label: entry[1][language], names: entry[2].map((option) => option[language]) }
    : { label: '', names: [] };
}

type FaceSliderKey = (typeof FACE_SLIDERS)[number][0];

function MiiPreview({ spec, lang }: { spec: MiiFaceSpec; lang: Lang }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState(false);
  const specRef = useRef<(next: MiiFaceSpec) => void>(() => {});
  const latestRef = useRef(spec);
  latestRef.current = spec;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // The editor shows a head built at the origin and facing -Z, with its own softer lights.
    const stage = createMiiStage(host, {
      drag: true,
      animate: false,
      lights: false,
      maxPixelRatio: 2,
      camera: { position: [0, 0.03, -1.55], lookAt: [0, 0, 0], fov: 34, near: 0.05, far: 10 },
    });
    if (!stage) {
      setWebglError(true);
      return;
    }
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(-1.5, 2, -2.5);
    stage.scene.add(new THREE.HemisphereLight(0xffffff, 0x91a7bb, 2.3), key);
    stage.content.rotation.y = 0.08;
    let model: THREE.Group | undefined;
    const show = (next: MiiFaceSpec) => {
      if (model) {
        stage.content.remove(model);
        disposeObjectTree(model);
      }
      model = createMiiHeadModel(next, 256);
      stage.content.add(model);
      stage.render();
    };
    show(latestRef.current);
    specRef.current = show;
    return () => {
      specRef.current = () => {};
      if (model) {
        stage.content.remove(model);
        disposeObjectTree(model);
      }
      stage.dispose();
    };
  }, []);

  // A new draft rebuilds only the head; the stage, lights and renderer stay.
  useEffect(() => {
    specRef.current(spec);
  }, [spec]);

  return (
    <>
      <div
        ref={hostRef}
        className="mii-preview"
        role="img"
        aria-label={lang === 'pt' ? 'Prévia 3D do Kwi' : '3D Kwi preview'}
        hidden={webglError}
      />
      {webglError && (
        <p role="alert" style={{ maxWidth: 320, padding: '0 16px', textAlign: 'center' }}>
          {lang === 'pt'
            ? 'Prévia 3D indisponível: o navegador não conseguiu iniciar o WebGL. Você ainda pode editar e salvar o Kwi normalmente.'
            : 'The 3D preview is unavailable because the browser could not start WebGL. You can still edit and save your Kwi.'}
        </p>
      )}
    </>
  );
}

function Swatches({
  label,
  palette,
  value,
  onPick,
}: {
  label: string;
  palette: readonly number[];
  value: number;
  onPick: (index: number) => void;
}) {
  return (
    <div className="mii-control">
      <span>{label}</span>
      <div className="mii-swatches">
        {palette.map((color, index) => (
          <button
            key={color}
            type="button"
            aria-label={`${label} ${index + 1}`}
            aria-pressed={index === value}
            style={{ background: cssColor(color) }}
            onClick={() => onPick(index)}
          />
        ))}
      </div>
    </div>
  );
}

function Styles({
  label,
  names,
  value,
  onPick,
}: {
  label: string;
  names: readonly string[];
  value: number;
  onPick: (index: number) => void;
}) {
  return (
    <div className="mii-control">
      <span>{label}</span>
      <div className="mii-styles">
        {names.map((name, index) => (
          <button key={name} type="button" aria-pressed={index === value} onClick={() => onPick(index)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="mii-slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <b aria-hidden="true">{value}</b>
    </label>
  );
}

export function MiiCreator({ onClose }: { onClose: () => void }) {
  const { lang, tr } = useLang();
  const [spec, setSpec] = useState(loadPlayerMii);
  const [tab, setTab] = useState<Tab>('face');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'session'>('idle');
  const update = (patch: Partial<MiiFaceSpec>) => {
    setSaveStatus('idle');
    setSpec((current) => normalizeMiiFaceSpec({ ...current, ...patch }));
  };
  const updateSlider = (key: FaceSliderKey, value: number) => {
    setSaveStatus('idle');
    setSpec((current) => normalizeMiiFaceSpec({ ...current, [key]: value }));
  };
  // Sliders are data-driven from the same FACE_SLIDERS the site editor uses; ranges come from
  // the face model's validation limits, so a slider can never offer a value normalize would clamp.
  const sliderControl = (key: FaceSliderKey) => {
    const entry = FACE_SLIDERS.find(([id]) => id === key);
    if (!entry) return null;
    const [, title, min, max] = entry;
    return (
      <Slider
        key={key}
        label={title[lang]}
        min={min}
        max={max}
        value={spec[key]}
        onChange={(value) => updateSlider(key, value)}
      />
    );
  };

  return (
    <section className="menu mii-editor" aria-label={tr('Editor de Kwi', 'Kwi editor')}>
      <header className="menu-header">
        <h1>{tr('Editor de Kwi', 'Kwi editor')}</h1>
        <button
          type="button"
          className="logo-btn"
          onClick={onClose}
          aria-label={tr('Voltar ao menu de jogos', 'Return to the game menu')}
        >
          <span className="logo">
            <img className="brand-logo" src="/images/nevergear-logo.webp" alt="Nevergear" width={1200} height={234} />{' '}
            <i>Sports</i>
          </span>
        </button>
      </header>
      <div className="mii-workbench">
        <div className="mii-stage">
          <MiiPreview spec={spec} lang={lang} />
          <p>{tr('Arraste para girar', 'Drag to rotate')}</p>
        </div>
        <div className="mii-panel">
          <div className="mii-tabs" role="tablist">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
              >
                {faceStyleText(item.style, lang).label}
              </button>
            ))}
          </div>
          <div className="mii-options">
            {tab === 'face' && (
              <>
                <Swatches
                  label={tr('Pele', 'Skin')}
                  palette={SKIN_PALETTE}
                  value={spec.skin}
                  onPick={(skin) => update({ skin })}
                />
                <Styles
                  label={faceStyleText('head', lang).label}
                  names={faceStyleText('head', lang).names}
                  value={spec.head}
                  onPick={(head) => update({ head })}
                />
                <Styles
                  label={faceStyleText('beard', lang).label}
                  names={faceStyleText('beard', lang).names}
                  value={spec.beard}
                  onPick={(beard) => update({ beard })}
                />
              </>
            )}
            {tab === 'hair' && (
              <>
                <Swatches
                  label={tr('Cor do cabelo', 'Hair color')}
                  palette={HAIR_PALETTE}
                  value={spec.hairColor}
                  onPick={(hairColor) => update({ hairColor })}
                />
                <Styles
                  label={faceStyleText('hair', lang).label}
                  names={faceStyleText('hair', lang).names}
                  value={spec.hair}
                  onPick={(hair) => update({ hair })}
                />
              </>
            )}
            {tab === 'eyes' && (
              <>
                <Swatches
                  label={tr('Cor dos olhos', 'Eye color')}
                  palette={EYE_PALETTE}
                  value={spec.eyeColor}
                  onPick={(eyeColor) => update({ eyeColor })}
                />
                <Styles
                  label={faceStyleText('eyes', lang).label}
                  names={faceStyleText('eyes', lang).names}
                  value={spec.eyes}
                  onPick={(eyes) => update({ eyes })}
                />
                {sliderControl('eyeY')}
                {sliderControl('eyeSpacing')}
                {sliderControl('eyeScale')}
                {sliderControl('eyeTilt')}
              </>
            )}
            {tab === 'brows' && (
              <>
                <Styles
                  label={faceStyleText('brows', lang).label}
                  names={faceStyleText('brows', lang).names}
                  value={spec.brows}
                  onPick={(brows) => update({ brows })}
                />
                {sliderControl('browY')}
                {sliderControl('browTilt')}
              </>
            )}
            {tab === 'nose' && (
              <>
                <Styles
                  label={faceStyleText('nose', lang).label}
                  names={faceStyleText('nose', lang).names}
                  value={spec.nose}
                  onPick={(nose) => update({ nose })}
                />
                {sliderControl('noseY')}
              </>
            )}
            {tab === 'mouth' && (
              <>
                <Swatches
                  label={tr('Cor dos lábios', 'Lip color')}
                  palette={LIP_PALETTE}
                  value={spec.lipColor}
                  onPick={(lipColor) => update({ lipColor })}
                />
                <Styles
                  label={faceStyleText('mouth', lang).label}
                  names={faceStyleText('mouth', lang).names}
                  value={spec.mouth}
                  onPick={(mouth) => update({ mouth })}
                />
                {sliderControl('mouthY')}
                {sliderControl('mouthWidth')}
                {sliderControl('mouthCurve')}
              </>
            )}
            {tab === 'glasses' && (
              <>
                <Swatches
                  label={tr('Cor dos óculos', 'Glasses color')}
                  palette={GLASSES_PALETTE}
                  value={spec.glassesColor}
                  onPick={(glassesColor) => update({ glassesColor })}
                />
                <Styles
                  label={faceStyleText('glasses', lang).label}
                  names={faceStyleText('glasses', lang).names}
                  value={spec.glasses}
                  onPick={(glasses) => update({ glasses })}
                />
              </>
            )}
          </div>
          <div className="mii-actions">
            <button
              type="button"
              className="nevergear-btn"
              onClick={() => {
                setSaveStatus('idle');
                setSpec(generateMiiFromSeed(`${Date.now()}-${Math.random()}`));
              }}
            >
              {tr('Aleatório', 'Random')}
            </button>
            <button
              type="button"
              className="nevergear-btn mii-save"
              onClick={() => {
                setSaveStatus(savePlayerMii(spec) ? 'saved' : 'session');
              }}
            >
              {tr('Salvar', 'Save')}
            </button>
            <button type="button" className="nevergear-btn" onClick={onClose}>
              {tr('Voltar', 'Back')}
            </button>
            {saveStatus === 'saved' && <strong role="status">{tr('Salvo!', 'Saved!')}</strong>}
            {saveStatus === 'session' && (
              <strong role="status" style={{ color: '#8a5a00' }}>
                {tr(
                  'Salvo apenas nesta sessão: o armazenamento persistente não está disponível.',
                  'Saved for this session only: persistent storage is unavailable.',
                )}
              </strong>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
