// Generated offline service worker. Only listed app assets are stored.
const prefix = 'pagelens-pwa-' + self.registration.scope + '-';
const cacheName = prefix + '__VERSION__';
const assets = __ASSETS__;
const base = new URL(self.registration.scope);
const indexUrl = new URL('index.html',base).href;
const files = assets.map(a=>({url:new URL(a.path,base).href,size:a.size}));
const urls = new Set(files.map(a=>a.url));
const totalBytes = files.reduce((n,f)=>n+f.size,0);

async function listMissing(cache) {
  const known = new Set((await cache.keys()).map(r=>r.url));
  return files.filter(f=>!known.has(f.url));
}
async function notify(doneBytes) {
  const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for (const client of clients) {
    if (client.url.startsWith(base.href)) client.postMessage({type:'pagelens-cache-progress',doneBytes,totalBytes});
  }
}
let fillJob;
function fillCache() {
  if (fillJob) return fillJob;
  fillJob = (async()=>{
    const cache = await caches.open(cacheName);
    const missing = await listMissing(cache);
    let doneBytes = totalBytes - missing.reduce((n,f)=>n+f.size,0);
    await notify(doneBytes);
    let error;
    // Limit requests to three concurrent downloads to avoid overwhelming mobile connections.
    const workers = Array.from({length:Math.min(missing.length,3)},async()=>{
      while(missing.length && !error) {
        const file = missing.shift();
        try {
          const request = new Request(file.url,{cache:'reload',credentials:'same-origin'});
          const response = await fetch(request);
          if (!response.ok || response.redirected) throw Error('Cannot download '+file.url);
          // Cache storage keeps the actual network response; no user data is captured.
          await cache.put(file.url,response);
          doneBytes += file.size;
          await notify(doneBytes);
        } catch(err) {error = err;}
      }
    });
    await Promise.all(workers);
    if(error) throw error;
    if((await listMissing(cache)).length!==0)throw Error('Cache is incomplete.');
  })().finally(()=>{fillJob=undefined});
  return fillJob;
}
self.addEventListener('install',event=>{
  event.waitUntil(fillCache().catch(async(err)=>{await caches.delete(cacheName);throw err;}));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    // Only our own versions are removed. Updates activate when earlier windows close.
    for(const key of await caches.keys()) {
      if((key.startsWith(prefix)||key.startsWith('pagelens-'+self.registration.scope+'-'))&&key!==cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message',event=>{
  const reply = event.ports[0];
  if(!reply || !['pagelens-verify','pagelens-repair'].includes(event.data?.type))return;
  event.waitUntil((async()=>{
    try{
      if(event.data.type==='pagelens-repair')await fillCache();
      const cache=await caches.open(cacheName);
      const missing=await listMissing(cache);
      reply.postMessage({complete:missing.length===0,total:files.length,missing:missing.length});
    }catch(error){reply.postMessage({error:String(error)});}
  })());
});
self.addEventListener('fetch',event=>{
  const request = event.request;
  if(request.method!=='GET')return;
  const u = new URL(request.url);
  let href = u.href;
  if(request.mode==='navigate' && u.origin===base.origin &&
      (u.pathname===base.pathname || u.pathname===new URL(indexUrl).pathname)) href=indexUrl;
  if(!urls.has(href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const hit=await cache.match(href);
    if(hit)return hit;
    // Recover a single missing app resource if the device is online.
    const response=await fetch(href,{credentials:'same-origin'});
    if(response.ok&&!response.redirected)await cache.put(href,response.clone());
    return response;
  })());
});
