import type { BugEvidenceAnnotation } from '../types/bugs';

export function drawAnnotationShape(
  ctx: CanvasRenderingContext2D,
  shape: BugEvidenceAnnotation,
  scale = 1
) {
  const { type, x, y, width = 0, height = 0, color = '#EBD457', text } = shape;
  const sx = x * scale;
  const sy = y * scale;
  const sw = width * scale;
  const sh = height * scale;
  ctx.save();
  if (type === 'highlight') {
    ctx.fillStyle = `${color}99`;
    ctx.fillRect(sx, sy, sw, sh);
  } else if (type === 'rectangle') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * scale;
    ctx.strokeRect(sx, sy, sw, sh);
  } else if (type === 'arrow') {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2 * scale;
    const head = 10 * scale;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + sw, sy + sh);
    ctx.stroke();
    const angle = Math.atan2(sh, sw);
    const tipX = sx + sw;
    const tipY = sy + sh;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      tipX - head * Math.cos(angle - Math.PI / 6),
      tipY - head * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      tipX - head * Math.cos(angle + Math.PI / 6),
      tipY - head * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  } else if (type === 'text' && text) {
    ctx.font = `bold ${14 * scale}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(text, sx, sy);
  } else if (type === 'blur') {
    ctx.fillStyle = 'rgba(50, 38, 28, 0.55)';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.strokeStyle = '#32261C';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1 * scale;
    ctx.strokeRect(sx, sy, sw, sh);
    ctx.setLineDash([]);
  } else if (type === 'freehand' && shape.points && shape.points.length > 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    shape.points.forEach((p, i) => {
      const px = p.x * scale;
      const py = p.y * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  ctx.restore();
}

export function paintAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  annotations: BugEvidenceAnnotation[],
  scale: number
) {
  annotations.forEach((shape) => drawAnnotationShape(ctx, shape, scale));
}