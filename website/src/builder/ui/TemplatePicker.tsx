import { useEffect, useRef } from 'react';
import { THEMES } from '../render';

// Page-1 renders of example_CV.yaml in each theme, made by RenderCV itself
// (scripts/gen-themes.py --thumbnails).
const THUMBS = import.meta.glob('../themes/*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const thumbOf = (id: string) => THUMBS[`../themes/${id}.webp`];

export function TemplatePicker(props: { open: boolean; current: string; onPick: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) {
      d.showModal();
      // Start keyboard focus on the current template.
      d.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    } else if (!props.open && d.open) d.close();
  }, [props.open]);

  return (
    <dialog
      ref={ref}
      className="rb-picker"
      aria-labelledby="rb-picker-title"
      onClose={props.onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose(); // click on the backdrop
      }}
    >
      <div className="rb-picker-inner">
        <header className="rb-picker-head">
          <div>
            <h2 id="rb-picker-title">Choose a template</h2>
            <p>All of them are RenderCV themes. Your details stay the same and you can switch any time.</p>
          </div>
          <button type="button" className="rb-icon" aria-label="Close" onClick={props.onClose}>✕</button>
        </header>
        <div className="rb-picker-grid">
          {THEMES.map((t) => {
            const current = t.id === props.current;
            return (
              <button
                key={t.id}
                type="button"
                className="rb-theme"
                aria-pressed={current}
                onClick={() => {
                  props.onPick(t.id);
                  props.onClose();
                }}
              >
                <span className="rb-theme-img">
                  <img src={thumbOf(t.id)} alt="" loading="lazy" width={480} height={621} />
                  {current && <span className="rb-theme-current">Current</span>}
                </span>
                <span className="rb-theme-name">{t.label}</span>
                <span className="rb-theme-blurb">{t.blurb}</span>
              </button>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
