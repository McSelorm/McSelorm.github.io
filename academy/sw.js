const C='academy-v18';
const A=['./','index.html','handbook.html','cyber-ctf-world.html',
  'cyber-lab-3d.html',
  'cyber-range.html',
  'hall-of-fame.html',
  'learning-paths.html','hacking-levels.html','network-room.html','cyber-facility.html','smart-door.html','demo.html','leaderboard.html','linux-terminal.html','certificate.html','verify.html','teacher.html','getting-started.html','admin.html','preview.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(A)).then(()=>self.skipWaiting()).catch(()=>{}))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x.startsWith('academy-')).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  if(u.origin!==location.origin)return; // let cross-origin (fonts, supabase) go straight to network
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{const cc=res.clone();caches.open(C).then(c=>c.put(e.request,cc));return res}).catch(()=>caches.match('index.html'))));
});
