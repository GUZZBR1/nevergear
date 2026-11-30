import type { Lang } from './i18n';
import type { FramingAdvice } from './kinematics/framing';

export function gameText(lang: Lang, portuguese: string, english: string): string {
  return lang === 'pt' ? portuguese : english;
}

/** Display text for the language-neutral framing advice codes produced by `framingAdvice`. */
const FRAMING_ADVICE_TEXT: Record<FramingAdvice, { pt: string; en: string }> = {
  'no-body': { pt: 'Apareça na câmera', en: 'Step into the camera view' },
  'too-close': { pt: 'Afaste-se da câmera', en: 'Move farther from the camera' },
  headroom: { pt: 'Incline a câmera para cima ou afaste-se', en: 'Tilt the camera up or move farther away' },
  'too-far': { pt: 'Chegue mais perto', en: 'Move closer to the camera' },
  'off-center': { pt: 'Vá para o meio da imagem', en: 'Move to the center of the frame' },
};

export function localizedFramingAdvice(lang: Lang, advice: string | undefined): string | undefined {
  if (advice === undefined) return undefined;
  const lookup: Partial<Record<string, { pt: string; en: string }>> = FRAMING_ADVICE_TEXT;
  const localized = lookup[advice];
  return localized ? localized[lang] : advice;
}

export function placeLabel(place: number, lang: Lang): string {
  if (lang === 'pt') return `${place}º lugar`;
  const suffix =
    place % 100 >= 11 && place % 100 <= 13
      ? 'th'
      : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[place % 10] ?? 'th');
  return `${place}${suffix}`;
}
