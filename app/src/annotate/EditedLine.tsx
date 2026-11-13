import type { Annotation, PdfLine } from '../lib/types';
import { lineFont } from './lineFont';
import { rgba } from './geometry';

/**
 * An edited line of a PDF page: the paper over the original line, and the new text on the original's baseline in the
 * page's font, ink and size (no halo, no shadow: it is the document's own text, not a label on it).
 */
export function EditedLine({ a, line }: { a: Extract<Annotation, { kind: 'text' }>; line: PdfLine }) {
  const b = line.box, rot = a.rotation ?? 0;
  const lines = a.content.split('\n');
  return (
    <g>
      <rect x={b.x} y={b.y} width={b.width} height={b.height} fill={rgba({ ...line.paper, a: 255 })} />
      <g transform={rot ? `rotate(${rot} ${a.position.x} ${a.position.y})` : undefined}>
        {a.content.trim() !== '' && lines.map((s, i) => (
          <text key={i} x={a.position.x} y={a.position.y + 0.8 * a.size + i * 1.25 * a.size} fill={rgba({ ...a.color, a: 255 })}
            style={{ font: lineFont(line, a.size), whiteSpace: 'pre' }}>{s}</text>
        ))}
      </g>
    </g>
  );
}
