const input = document.getElementById('input');

function reset() {
  input.value = '';
  input.focus();
}

window.quickCapture.onShown(reset);
reset();

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    window.quickCapture.submit(text);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    window.quickCapture.cancel();
  }
});
