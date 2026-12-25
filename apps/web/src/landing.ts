// r6replay.com's landing page: the app's fonts (bundled, no font service) and its styles.
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './landing.css';

// "Copy" next to a text: data-copy is the id of the element that holds it
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) b.addEventListener('click', () => {
  const from = document.getElementById(b.dataset.copy!)!;
  navigator.clipboard.writeText(from.textContent ?? '').then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); },
    () => getSelection()?.selectAllChildren(from));
});
