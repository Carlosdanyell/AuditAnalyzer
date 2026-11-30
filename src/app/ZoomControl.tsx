/**
 * Zoom of the interface in the status bar (30/11/2026): − and + by level, the level itself as a list; the choice is
 * kept on this computer (zoomStore.ts). It does not change the exported workbook.
 */
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { cx } from '../components/cx';
import styles from './App.module.css';
import { DEFAULT_ZOOM, ZOOM_LEVELS, applyZoom, loadZoom, saveZoom, stepZoom, type ZoomLevel } from './zoomStore';

export function ZoomControl() {
  const [level, setLevel] = useState<ZoomLevel>(DEFAULT_ZOOM);
  useEffect(() => {
    let current = true;
    void loadZoom().then((saved) => {
      if (!current) return;
      applyZoom(saved);
      setLevel(saved);
    });
    return () => {
      current = false;
    };
  }, []);
  const choose = (next: ZoomLevel) => {
    applyZoom(next);
    setLevel(next);
    void saveZoom(next);
  };
  const first = ZOOM_LEVELS[0];
  const last = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
  return (
    <span className={styles.zoom} role="group" aria-label="Zoom da interface">
      <button type="button" className={styles.zoomStep} aria-label="Diminuir o zoom" title="Diminuir o zoom" disabled={level === first} onClick={() => choose(stepZoom(level, -1))}>
        <Icon name="minus" size={13} strokeWidth={2.4} />
      </button>
      <select className={cx(styles.zoomLevel)} aria-label="Zoom" title="Tamanho da interface" value={level} onChange={(e) => choose(Number(e.target.value) as ZoomLevel)}>
        {ZOOM_LEVELS.map((z) => (
          <option key={z} value={z}>
            {`${z}%`}
          </option>
        ))}
      </select>
      <button type="button" className={styles.zoomStep} aria-label="Aumentar o zoom" title="Aumentar o zoom" disabled={level === last} onClick={() => choose(stepZoom(level, 1))}>
        <Icon name="plus" size={13} strokeWidth={2.4} />
      </button>
    </span>
  );
}
