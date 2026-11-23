// Info tab of the right panel: file facts, camera summary, GPS (hidden until asked for) and every metadata tag.
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { errorMessage, type Backend } from '../lib/backend';
import type { ImageMetadata, ImageSummary } from '../lib/types';
import { cameraName, cameraSummary, detailRows, formatCoordinates, formatDateTaken, formatFileSize, formatModified, groupEntries, hasLocation, isEmptyMetadata, splitGpsEntries } from './format';
import './inspector.css';

type MetaState = { path: string; status: 'loading' } | { path: string; status: 'error'; message: string } | { path: string; status: 'ready'; meta: ImageMetadata };

export interface InspectorProps {
  backend: Backend;
  /** The image on screen (the edited image once an image edit is applied). */
  summary: ImageSummary | null;
  /** File the metadata of an edited (derived) image comes from: the navigation item's path; null when it has none (capture, paste). */
  sourcePath: string | null;
}

/** Metadata of `path`, fetched per file and dropped when the file changes; null path = nothing to read. */
function useMetadata(backend: Backend, path: string | null): MetaState | null {
  const [state, setState] = useState<MetaState | null>(null);
  useEffect(() => {
    if (!path) { setState(null); return; }
    let live = true;
    setState({ path, status: 'loading' });
    backend.imageMetadata(path).then(
      (meta) => { if (live) setState({ path, status: 'ready', meta }); },
      (e: unknown) => { if (live) setState({ path, status: 'error', message: errorMessage(e).message }); },
    );
    return () => { live = false; };
  }, [backend, path]);
  return state && state.path === path ? state : path ? { path, status: 'loading' } : null;
}

function useModified(backend: Backend, path: string | null): number | null {
  const [v, setV] = useState<{ path: string; ms: number | null } | null>(null);
  useEffect(() => {
    if (!path) { setV(null); return; }
    let live = true;
    backend.fileStat(path).then((st) => { if (live) setV({ path, ms: st.exists ? st.modifiedMs : null }); }, () => { if (live) setV({ path, ms: null }); });
    return () => { live = false; };
  }, [backend, path]);
  return v && v.path === path ? v.ms : null;
}

const Row = ({ k, v }: { k: string; v: string }) => <div className="insp-row"><dt>{k}</dt><dd title={v}>{v}</dd></div>;

function FileSection({ s, modifiedMs }: { s: ImageSummary; modifiedMs: number | null }) {
  const derived = !!s.derived;
  return (
    <section className="insp-sec" aria-labelledby="insp-file">
      <h3 id="insp-file">{t('File')}</h3>
      {derived && <p className="insp-banner" role="status">{t('Edited image (not saved yet)')}</p>}
      <dl>
        <Row k="Name" v={s.fileName} />
        <Row k="Format" v={s.format.toUpperCase()} />
        <Row k="Pixel size" v={`${s.width} × ${s.height} px`} />
        {!derived && <Row k="File size" v={formatFileSize(s.fileSize)} />}
        {!derived && modifiedMs != null && formatModified(modifiedMs) && <Row k="Modified" v={formatModified(modifiedMs)} />}
        <Row k="Colour profile" v={s.iccProfile ? `${s.iccProfile}${s.colorConverted ? ' (converted to sRGB)' : ''}` : 'None embedded (sRGB assumed)'} />
        <Row k="Bit depth" v={`${s.sourceBitDepth}-bit`} />
        <Row k="Alpha" v={s.hasAlpha ? 'Yes' : 'No'} />
      </dl>
    </section>
  );
}

function Gps({ gps, open, onToggle }: { gps: ImageMetadata['gps']; open: boolean; onToggle(): void }) {
  return (
    <section className="insp-sec" aria-labelledby="insp-gps">
      <h3 id="insp-gps">{t('Location')}</h3>
      <button type="button" className="insp-gps-badge" aria-expanded={open} onClick={onToggle} title={t(open ? 'Hide location' : 'Show location')}>
        <span className="insp-pin" aria-hidden="true" />{t('Contains location')}<span className="insp-gps-hint">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && gps && (
        <p className="insp-coords" role="status">
          {formatCoordinates(gps)}{gps.altitudeM != null ? ` · ${Math.round(gps.altitudeM)} m` : ''}
        </p>
      )}
    </section>
  );
}

function MetaSections({ meta, path }: { meta: ImageMetadata; path: string }) {
  // one reveal for the badge, the coordinates and every GPS row of the table; it resets when the file changes
  const [shown, setShown] = useState<string | null>(null);
  const revealed = shown === path;
  if (isEmptyMetadata(meta)) return <p className="insp-empty">{t('This file has no camera or EXIF metadata.')}</p>;
  const name = cameraName(meta); const summary = cameraSummary(meta); const details = detailRows(meta);
  const hasCamera = !!(name || summary || meta.dateTaken || details.length);
  const { gps: gpsRows, rest } = splitGpsEntries(meta.entries);
  const groups = groupEntries(revealed ? meta.entries : rest);
  return (
    <>
      {hasCamera && (
        <section className="insp-sec" aria-labelledby="insp-cam">
          <h3 id="insp-cam">{t('Camera')}</h3>
          {name && <p className="insp-cam-name">{name}</p>}
          {summary && <p className="insp-cam-sum">{summary}</p>}
          <dl>
            {meta.dateTaken && <Row k="Date taken" v={formatDateTaken(meta.dateTaken)} />}
            {details.map(([k, v]) => <Row key={k} k={k} v={v} />)}
          </dl>
        </section>
      )}
      {hasLocation(meta) && <Gps gps={meta.gps} open={revealed} onToggle={() => setShown(revealed ? null : path)} />}
      {(groups.length > 0 || gpsRows.length > 0) && (
        <details className="insp-all">
          <summary>{t('All metadata')} <span className="insp-count">{meta.entries.length}</span></summary>
          <table>
            {groups.map((g) => (
              <tbody key={g.group}>
                <tr className="insp-group"><th colSpan={2} scope="colgroup">{g.group}</th></tr>
                {g.rows.map((r, i) => <tr key={`${r.tag}-${i}`}><th scope="row">{r.tag}</th><td>{r.value}</td></tr>)}
              </tbody>
            ))}
            {!revealed && gpsRows.length > 0 && (
              <tbody>
                <tr className="insp-group"><th colSpan={2} scope="colgroup">{t('GPS')}</th></tr>
                <tr><th scope="row">{t('Location')}</th><td>Hidden ({gpsRows.length} values)</td></tr>
              </tbody>
            )}
          </table>
        </details>
      )}
    </>
  );
}

export function InspectorPanel({ backend, summary, sourcePath }: InspectorProps) {
  const derived = !!summary?.derived;
  const metaPath = summary ? (derived ? sourcePath : summary.path) : null;
  const meta = useMetadata(backend, metaPath);
  const modified = useModified(backend, summary && !derived ? summary.path : null);

  if (!summary) return <div className="insp"><p className="insp-empty">{t('Open an image to see its details.')}</p></div>;
  return (
    <div className="insp">
      <FileSection s={summary} modifiedMs={modified} />
      {meta && (
        <>
          {derived && <p className="insp-note">{t('Metadata of the original file.')}</p>}
          {meta.status === 'loading' && <p className="insp-empty" role="status">{t('Reading metadata…')}</p>}
          {meta.status === 'error' && <p className="insp-empty" role="alert">Could not read metadata: {meta.message}</p>}
          {meta.status === 'ready' && <MetaSections meta={meta.meta} path={meta.path} />}
        </>
      )}
    </div>
  );
}
