export const trackInputModality = (document: Document): void => {
  document.addEventListener('pointerdown', () => {
    document.documentElement.dataset.inputModality = 'pointer';
  }, true);
  document.addEventListener('keydown', (event) => {
    if (!event.metaKey && !event.altKey && !event.ctrlKey) {
      document.documentElement.dataset.inputModality = 'keyboard';
    }
  }, true);
};
