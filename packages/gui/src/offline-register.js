if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('service-worker.js', import.meta.url)).catch((error) => {
    console.error('Unable to prepare PAX for offline startup:', error);
  });
}
