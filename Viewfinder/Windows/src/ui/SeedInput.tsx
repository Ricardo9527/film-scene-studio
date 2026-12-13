import React, { useRef, useState } from 'react';
import { readSeed, seedError, type Seed } from '../native/seed';

type Props = {
  label: string;
  value: Seed;
  disabled: boolean;
  submit: (seed: Seed) => void;
  draggable?: boolean;
};

export function SeedInput({ label, value, disabled, submit, draggable }: Props) {
  const [draft, setDraft] = useState<string>();
  const drag = useRef<{ x: number; start: bigint; current: string } | null>(null);
  const invalid = draft !== undefined && readSeed(draft) === undefined;
  function commit(text: string) {
    const seed = readSeed(text);
    if (seed === undefined) {
      setDraft(text);
      return;
    }
    setDraft(undefined);
    if (seed !== value) submit(seed);
  }
  const input = (
    <input
      aria-label={label}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      className="seed-input"
      aria-invalid={invalid}
      value={draft ?? String(value)}
      disabled={disabled}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={(e) => commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          setDraft(undefined);
        }
      }}
    />
  );
  return (
    <>
      {draggable ? (
        <div className="vf-number" aria-disabled={disabled}>
          <span
            title="横拖调整，Shift 快调，Alt 微调"
            onPointerDown={(e) => {
              if (disabled || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, start: BigInt(value), current: String(value) };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const step = Math.round((e.clientX - d.x) * (e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1));
              const next = String(d.start + BigInt(step));
              if (readSeed(next) !== undefined) {
                d.current = next;
                setDraft(next);
              }
            }}
            onPointerCancel={() => {
              drag.current = null;
              setDraft(undefined);
            }}
            onPointerUp={() => {
              const d = drag.current;
              drag.current = null;
              if (d) commit(d.current);
            }}
          >
            {label}
          </span>
          {input}
        </div>
      ) : (
        input
      )}
      {invalid && (
        <p className="seed-error" role="alert">
          {seedError}
        </p>
      )}
    </>
  );
}
