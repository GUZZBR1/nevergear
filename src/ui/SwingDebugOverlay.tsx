import { useEffect, useState } from 'react';
import type { SwingDiagnostics, SwingDiagnosticRecord } from '../kinematics/actionPipeline';
import { useLang } from '../i18n';

interface SwingDebugSession {
  startedAtIso: string;
  startedAtPerformanceMs: number;
}

interface Props {
  active: boolean;
  readDiagnostics: () => SwingDiagnostics;
  session?: SwingDebugSession;
}

function dispositionText(disposition: SwingDiagnosticRecord['disposition'], lang: 'pt' | 'en'): string {
  const labels: Record<SwingDiagnosticRecord['disposition'], { pt: string; en: string }> = {
    emitted: { pt: 'enviado ao jogo', en: 'sent to game' },
    refractory: { pt: 'intervalo mínimo', en: 'refractory' },
    arbitration: { pt: 'arbitragem entre mãos', en: 'cross-hand arbitration' },
    'tracking-loss': { pt: 'perda de tracking', en: 'tracking loss' },
    'calibration-loss': { pt: 'calibração insuficiente', en: 'calibration unavailable' },
  };
  return labels[disposition][lang];
}

function vectorText(vector: { x: number; y: number; z: number } | undefined): string {
  if (!vector) return '—';
  return `${vector.x.toFixed(2)} / ${vector.y.toFixed(2)} / ${vector.z.toFixed(2)}`;
}

function downloadReport(diagnostics: SwingDiagnostics, session?: SwingDebugSession): void {
  const payload = {
    schemaVersion: 1,
    sport: 'tennis',
    exportedAt: new Date().toISOString(),
    sessionStartedAt: session?.startedAtIso ?? null,
    timestampClock: 'PoseSnapshot.timestampMs uses the browser performance timeline.',
    privacy: {
      includesVideo: false,
      includesRawPoseLandmarks: false,
      includesOnlySwingSummaries: true,
    },
    diagnostics: {
      ...diagnostics,
      recent: diagnostics.recent.map((record) => ({
        ...record,
        elapsedSinceSessionStartMs: session
          ? Math.round(record.peakTimestampMs - session.startedAtPerformanceMs)
          : null,
      })),
    },
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  const datePart = (session?.startedAtIso ?? new Date().toISOString()).replace(/[:.]/g, '-');
  link.href = url;
  link.download = `tennis-swing-diagnostics-${datePart}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Match-scoped swing adjudication metrics, opt-in with `?swingDebug=1`. */
export function SwingDebugOverlay({ active, readDiagnostics, session }: Props) {
  const { lang, tr } = useLang();
  const [diagnostics, setDiagnostics] = useState(readDiagnostics);

  useEffect(() => {
    setDiagnostics(readDiagnostics());
    if (!active) return;
    const timer = window.setInterval(() => setDiagnostics(readDiagnostics()), 250);
    return () => window.clearInterval(timer);
  }, [active, readDiagnostics]);

  const recent = diagnostics.recent.slice(-6).reverse();
  return <aside className="swing-debug" aria-label={tr('Diagnóstico dos swings', 'Swing diagnostics')}>
    <header>
      <strong>{tr('Diagnóstico do tênis', 'Tennis diagnostics')}</strong>
      <span>{tr('sessão atual', 'current session')}</span>
    </header>
    <dl>
      <dt>{tr('confirmados', 'confirmed')}</dt><dd>{diagnostics.confirmed}</dd>
      <dt>{tr('enviados ao jogo', 'sent to game')}</dt><dd>{diagnostics.emitted}</dd>
      <dt>{tr('rejeitados pelo intervalo', 'rejected by refractory')}</dt><dd>{diagnostics.suppressedByRefractory}</dd>
      <dt>{tr('rejeitados pela arbitragem', 'rejected by arbitration')}</dt><dd>{diagnostics.suppressedByArbitration}</dd>
      <dt>{tr('perda de tracking / escala', 'tracking / scale loss')}</dt>
      <dd>{diagnostics.droppedByTrackingLoss} / {diagnostics.droppedByCalibration}</dd>
      <dt>{tr('janelas abortadas', 'aborted windows')}</dt>
      <dd>{diagnostics.pendingAbortedByTrackingLoss} / {diagnostics.pendingAbortedByCalibration}</dd>
    </dl>
    <strong className="swing-debug-recent-title">{tr('últimos candidatos confirmados', 'latest confirmed candidates')}</strong>
    {recent.length > 0 ? <ol>
      {recent.map((record) => <li key={record.id}>
        <span>
          {session ? `+${((record.peakTimestampMs - session.startedAtPerformanceMs) / 1000).toFixed(1)}s · ` : ''}
          {record.hand} {record.side} · {dispositionText(record.disposition, lang)}
        </span>
        <small>
          power01 {record.power01.toFixed(2)} · {tr('vetor x/y/z', 'vector x/y/z')} {vectorText(record.measurement?.direction)} · {tr('pontuação de pose', 'pose score')} {record.measurement?.directionConfidence.toFixed(2) ?? '—'} · {record.measurement?.sampleCount ?? '—'} {tr('amostras', 'samples')} / {record.measurement?.durationMs.toFixed(0) ?? '—'} ms
        </small>
      </li>)}
    </ol> : <p>{tr('Faça alguns swings para preencher o relatório.', 'Make a few swings to populate the report.')}</p>}
    <button type="button" onClick={() => downloadReport(readDiagnostics(), session)}>
      {tr('Baixar diagnóstico JSON', 'Download JSON diagnostics')}
    </button>
    <small className="swing-debug-privacy">{tr('Só métricas de movimento; sem vídeo ou landmarks brutos.', 'Motion metrics only; no video or raw landmarks.')}</small>
  </aside>;
}
