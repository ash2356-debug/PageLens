// The PWA lifecycle is independent of OCR and does not store scanned photos or text.
(() => {
  'use strict';
  if (Lens.embedded || !/^https?:$/.test(location.protocol)) return;
  const byId = id => document.getElementById(id);
  const install = byId('install'), panel = byId('offline-panel'), progress = byId('offline-progress');
  const dialog = byId('installDialog'), native = byId('native-install'), label = byId('install-label');
  const display = matchMedia('(display-mode: standalone)');
  const smallScreen = matchMedia('(max-width: 440px)');
  let registration;
  let deferredPrompt;
  let installedNow = false;
  let setup = 'preparing';
  let progressText = '';
  let registrationJob;
  let cacheJob;
  let updateWaiting = false;
  let checkGeneration = 0;
  const standalone = () => display.matches || navigator.standalone === true || installedNow;
  function render(state, detail = '', percent = 0) {
    setup = state;
    progressText = detail;
    const ready = state === 'ready';
    const error = state === 'error';
    const title = ready ? 'Offline ready' : error ? 'Offline setup incomplete' : 'Preparing offline files';
    const copy = detail || (ready ? 'Both OCR readers are saved on this device.' : error ? 'Connect to the internet and retry.' : 'Keep this page open while the OCR files download.');
    panel.hidden = ready && !updateWaiting && !smallScreen.matches;
    panel.classList.toggle('error', error);
    byId('offline-title').textContent = updateWaiting && ready ? 'Update ready' : title;
    byId('offline-detail').textContent = updateWaiting && ready ? 'Save your text, then close and reopen all PageLens windows to update.' : copy;
    progress.hidden = state !== 'preparing';
    if (!progress.hidden) {
      if (percent > 0) progress.value = Math.max(0, Math.min(100, percent));
      else progress.removeAttribute('value'); // indeterminate until file sizes are known
    }
    byId('offline-retry').hidden = !error;
    byId('local').textContent = ready ? 'Offline ready' : 'On-device OCR';
    const status = byId('install-status');
    status.textContent = title + ' · ' + copy;
    byId('installDialog').querySelector('.install-state').classList.toggle('problem', !ready);
    byId('install-heading').textContent = standalone() ? 'Offline app' : 'Install PageLens Pro';
    install.hidden = false;
    label.textContent = standalone() ? 'Offline' : 'Install';
    native.hidden = !deferredPrompt || standalone();
    native.disabled = !ready;
    byId('manual-install').hidden = standalone() || !!deferredPrompt;
    byId('persist').disabled = !ready || !navigator.storage?.persist;
  }
  function tellWorker(worker, type, timeout = 20000) {
    return new Promise((resolve,reject) => {
      if (!worker) return reject(new Error('Reader cache is not active.'));
      const channel = new MessageChannel();
      const timer = setTimeout(() => {
        channel.port1.close(); reject(new Error('Offline cache did not respond.'));
      }, timeout);
      channel.port1.onmessage = ({data}) => {
        clearTimeout(timer);
        channel.port1.close();
        if (data?.error) reject(new Error(data.error));
        else resolve(data);
      };
      try { worker.postMessage({type}, [channel.port2]); }
      catch (err) {clearTimeout(timer);channel.port1.close();reject(err);}
    });
  }
  async function verify() {
    const generation = ++checkGeneration;
    const worker = registration?.active;
    if (!worker) return;
    try {
      const status = await tellWorker(worker, 'pagelens-verify');
      if (generation !== checkGeneration) return;
      if (status?.complete === true) {
        updateWaiting = !!registration.waiting;
        render('ready');
      } else {
        render('error', 'Some offline files are missing. Connect to the internet and retry.');
      }
    } catch (e) {
      if (generation === checkGeneration) render('error', 'Unable to check the offline files. Retry when connected.');
    }
  }
  function watchWorker(worker) {
    if (!worker) return;
    const onState = () => {
      if (worker.state === 'redundant' && !registration?.active) {
        render('error', 'Initial download did not finish. Check your connection and available storage.');
      }
      if (worker.state === 'installed' && registration?.active && registration.active !== worker) {
        updateWaiting = true;
        verify();
      }
      if (worker.state === 'activated') verify();
    };
    worker.addEventListener('statechange', onState);
    onState();
  }
  async function register() {
    if (registrationJob) return registrationJob;
    if (!isSecureContext || !('serviceWorker' in navigator)) {
      render('error', 'Installation and offline caching need HTTPS (or localhost) in a supported browser.');
      byId('offline-retry').hidden = true;
      return;
    }
    registrationJob = (async () => {
      render('preparing');
      try {
        registration = await navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'});
        registration.addEventListener('updatefound', () => {
          watchWorker(registration.installing);
        });
        watchWorker(registration.installing);
        if (registration.active) await verify();
        else if (!registration.installing && !registration.waiting) render('error');
      } catch (e) {
        render('error', 'Could not prepare offline scanning. Open the HTTPS website in Chrome or Edge and try again.');
      }
    })();
    try { await registrationJob; } finally {registrationJob=undefined;}
  }
  async function repair() {
    if (cacheJob) return;
    if (!registration?.active) {
      await register();
      return;
    }
    ++checkGeneration;
    render('preparing','Restoring missing OCR files…');
    cacheJob = tellWorker(registration.active,'pagelens-repair',600000);
    try {await cacheJob; await verify();}
    catch {render('error','Unable to restore offline files. Check your connection and available storage.');}
    finally {cacheJob=undefined;}
  }
  function showInstall() {
    if (!dialog.open) dialog.showModal();
    if (navigator.storage?.persisted) {
      navigator.storage.persisted().then(persistent => {
        if (persistent) {
          byId('persist-status').textContent = 'Persistent storage is enabled.';
          byId('persist').hidden = true;
        }
      }).catch(()=>{});
    }
  }
  async function promptInstall() {
    if (!deferredPrompt || setup !== 'ready' || standalone()) {
      showInstall();
      return;
    }
    // Native installation must be invoked within the click's user activation.
    const event = deferredPrompt;
    deferredPrompt = null;
    native.hidden = true;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice?.outcome === 'accepted') {
        if (dialog.open) dialog.close();
      } else {
        showInstall();
      }
    } catch {
      showInstall();
    } finally {
      render(setup, progressText);
    }
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    render(setup,progressText);
  });
  window.addEventListener('appinstalled', () => {
    installedNow = true;deferredPrompt = null;
    if (dialog.open) dialog.close();
    render(setup,progressText);
  });
  display.addEventListener?.('change',()=>render(setup,progressText));
  smallScreen.addEventListener?.('change',()=>render(setup,progressText));
  install.addEventListener('click', () => {
    if (deferredPrompt && setup === 'ready' && !standalone()) promptInstall();
    else showInstall();
  });
  native.addEventListener('click',promptInstall);
  byId('closeInstall').addEventListener('click',()=>dialog.close());
  byId('offline-retry').addEventListener('click', () => {if(navigator.onLine) repair();else render('error','Reconnect to the internet, then tap Retry.');});
  byId('persist').addEventListener('click', async () => {
    try {
      const granted = await navigator.storage.persist();
      byId('persist-status').textContent = granted ? 'Persistent storage is enabled.' : 'The browser did not grant persistent storage. Keep the offline ZIP as a backup.';
      byId('persist').hidden = granted;
    } catch {
      byId('persist-status').textContent = 'Persistent storage is unavailable in this browser.';
    }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', ({data,source}) => {
      if (data?.type !== 'pagelens-cache-progress' || setup !== 'preparing') return;
      if (registration && source !== registration.installing && source !== registration.active) return;
      const n = (data.doneBytes/1048576).toFixed(1);
      const total = (data.totalBytes/1048576).toFixed(1);
      render('preparing', n+' of '+total+' MB saved. Keep this page open.',data.totalBytes?100*data.doneBytes/data.totalBytes:0);
    });
    navigator.serviceWorker.addEventListener('controllerchange',()=>verify());
  }
  window.addEventListener('online',()=>{if(setup==='error'&&isSecureContext&&'serviceWorker' in navigator)repair();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&registration?.active&&setup==='ready'&&!cacheJob)verify();});
  register();
})();
