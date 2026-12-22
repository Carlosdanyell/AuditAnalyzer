import { useId, useState, type DragEvent } from 'react';
import { Icon } from './Icon';
import styles from './FileDrop.module.css';

interface FileDropProps {
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  /** Title of the drop area (from the module of the analysis). */
  title?: string;
  /** Accepted file extensions, lower case, or any file (decided by its content), from the module. */
  extensions?: readonly string[] | 'any';
  /** What to pick, shown instead of the extensions when any file is accepted. */
  hint?: string;
  multiple?: boolean;
}

const XLSX = ['.xlsx'] as const;

/**
 * Drop area plus file picker for the files of the selected analysis (one or more .xlsx by default). With `any`, every
 * file is listed and the analysis recognizes it by its content.
 */
export function FileDrop({ disabled = false, onFiles, title = 'Arraste os arquivos aqui', extensions = XLSX, hint, multiple = true }: FileDropProps) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const any = extensions === 'any';
  const list = any ? [] : extensions;
  const accepted = (file: File) => any || list.some((ext) => file.name.toLowerCase().endsWith(ext));

  function accept(list: FileList | null) {
    const files = Array.from(list ?? []);
    setRejected(files.filter((f) => !accepted(f)).map((f) => f.name));
    const valid = files.filter(accepted);
    if (valid.length > 0) onFiles(multiple ? valid : valid.slice(0, 1));
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    if (!disabled) setDragging(true);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) accept(e.dataTransfer.files);
  }

  return (
    <div>
      <label
        htmlFor={inputId}
        className={[styles.zone, dragging && styles.dragging, disabled && styles.disabled].filter(Boolean).join(' ')}
        onDragOver={onDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <span className={styles.icon} aria-hidden="true">
          <Icon name="upload" size={26} />
        </span>
        <span className={styles.title}>{dragging ? 'Solte para adicionar' : title}</span>
        <span className={styles.hint}>
          ou <span className={styles.link}>selecione no computador</span> — {multiple ? 'um ou mais arquivos' : 'um arquivo'}
          {any ? `: ${hint ?? 'qualquer extensão'}` : ` ${list.join(', ')}`}
        </span>
        {!any && (
          <span className={styles.formats} aria-hidden="true">
            {list.map((ext) => (
              <span key={ext}>{ext}</span>
            ))}
            <span>até ~1 milhão de linhas por arquivo</span>
          </span>
        )}
        <input
          id={inputId}
          className={styles.input}
          type="file"
          {...(!any && { accept: list.join(',') })}
          multiple={multiple}
          disabled={disabled}
          onChange={(e) => {
            accept(e.currentTarget.files);
            e.currentTarget.value = '';
          }}
        />
      </label>
      {rejected.length > 0 && (
        <p className={styles.rejected} role="alert">
          <Icon name="alert" size={16} />
          {rejected.length === 1 ? 'Ignorado por não ser' : 'Ignorados por não serem'} {list.join(' ou ')}: {rejected.join(', ')}
        </p>
      )}
    </div>
  );
}
