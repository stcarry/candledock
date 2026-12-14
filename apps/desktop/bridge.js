(() => {
  const host = window.webkit.messageHandlers.desktop;
  const originalFetch = window.fetch.bind(window);
  window.__funnestDesktop = true;
  const uiLang = () => {
    let stored = null;
    try { stored = window.localStorage.getItem('candledock-lang'); } catch (_) {}
    let browser = '';
    try { browser = window.navigator.language; } catch (_) {}
    return (stored || browser || 'en').toLowerCase().startsWith('ko') ? 'ko' : 'en';
  };
  window.fetch = async (input, options) => {
    const path = typeof input === 'string' ? input : input.url;
    if (!path.startsWith('/api/')) return originalFetch(input, options);
    const result = await host.postMessage(window.__funnestBacktest ? {action:'backtest',path,method:options?.method || 'GET',body:options?.body || '',lang:uiLang()} : {action:'market',path});
    return new Response(JSON.stringify(result.body), {status:result.status, headers:{'Content-Type':'application/json'}});
  };
  class DesktopNotification extends EventTarget {
    static permission = window.__funnestPermission || 'default';
    static async requestPermission() {
      this.permission = await host.postMessage({action:'requestPermission'});
      return this.permission;
    }
    constructor(title, options = {}) {
      super();
      if (DesktopNotification.permission !== 'granted') return;
      host.postMessage({action:'notify',title:String(title),body:String(options.body || ''),tag:String(options.tag || '')})
        .catch(error => console.warn('macOS notification:', error));
    }
    close() {}
  }
  window.Notification = DesktopNotification;
})();
