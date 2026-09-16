let startX = 0;
let startY = 0;
let dragging = false;

const sel = document.getElementById('sel');

function rectFrom(e) {
  const x = Math.min(e.clientX, startX);
  const y = Math.min(e.clientY, startY);
  const width = Math.abs(e.clientX - startX);
  const height = Math.abs(e.clientY - startY);
  return { x, y, width, height };
}

document.addEventListener('mousedown', (e) => {
  dragging = true;
  startX = e.clientX;
  startY = e.clientY;
  sel.style.left = `${startX}px`;
  sel.style.top = `${startY}px`;
  sel.style.width = '0px';
  sel.style.height = '0px';
  sel.style.display = 'block';
});

document.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const r = rectFrom(e);
  sel.style.left = `${r.x}px`;
  sel.style.top = `${r.y}px`;
  sel.style.width = `${r.width}px`;
  sel.style.height = `${r.height}px`;
});

document.addEventListener('mouseup', (e) => {
  if (!dragging) return;
  dragging = false;
  const r = rectFrom(e);
  if (r.width < 3 || r.height < 3) {
    window.overlay.cancel();
    return;
  }
  window.overlay.finish(r);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.overlay.cancel();
});
