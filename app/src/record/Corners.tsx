// The four pink corner brackets of a recorded area: in the region picker (`rec-region-box`) and on the paused frame
// (`live-frame`). Styled in record.css (`.rec-corner`).

export function Corners() {
  return <>{(['tl', 'tr', 'bl', 'br'] as const).map((c) => <i key={c} className={`rec-corner ${c}`} aria-hidden="true" />)}</>;
}
