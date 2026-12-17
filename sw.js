const base=self.registration.scope, sessions=new Map(), enc=new TextEncoder();
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
async function openFile(name,key,path,info){
 const uri=new URL(name,base);if(name==='catalog.bin')uri.searchParams.set('t',Date.now());
 const res=await fetch(uri,{cache:name==='catalog.bin'?'no-store':'default',credentials:'omit'});
 if(!res.ok)throw Error('Missing file');
 const data=new Uint8Array(await res.arrayBuffer());
 if(info)info.version=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
 const unpacked=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12),additionalData:enc.encode(path)},key,data.subarray(12));
 return new Blob([unpacked]).stream().pipeThrough(new DecompressionStream('gzip'));
}
async function unlock(id,secret){
 const info={secret};info.map=await new Response(await openFile('catalog.bin',secret,'catalog',info)).json();
 sessions.set(id,info);return info;
}
self.addEventListener('message',e=>{
 if(!e.source||e.source.url.split(/[?#]/)[0]!==base||!e.data?.session)return;
 e.waitUntil(unlock(e.data.session,e.data.secret).then(info=>e.ports[0].postMessage(e.data.versioned ? {version:info.version} : 'ok')).catch(()=>e.ports[0].postMessage('error')));
});
async function restore(id){
 const pages=(await clients.matchAll({type:'window'})).filter(c=>c.url.split(/[?#]/)[0]===base);
 if(!pages.length)throw Error('Closed');
 const key=await new Promise((ok,no)=>{
  const timer=setTimeout(()=>no(Error('Timed out')),3500);
  for(const client of pages){
   const ch=new MessageChannel();ch.port1.onmessage=e=>{clearTimeout(timer);ok(e.data.secret)};
   client.postMessage({ask:id},[ch.port2]);
  }
 });
 return unlock(id,key);
}
self.addEventListener('fetch',e=>{
 const prefix=base+'view/';
 if(!e.request.url.startsWith(prefix))return;
 e.respondWith((async()=>{
  try{
   const url=e.request.url.slice(prefix.length).split('?')[0],i=url.indexOf('/');
   const id=url.slice(0,i);let path=decodeURIComponent(url.slice(i+1));
   if(path.endsWith('/'))path+='index.html';
   const {secret,map}=sessions.get(id)||await restore(id);
   if(!Object.hasOwn(map,path))return new Response('Нет такой работы',{status:404});
   const [file,type]=map[path];
   return new Response(await openFile(file,secret,path),{headers:{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  }catch{return new Response('Откройте исходную ссылку на галерею ещё раз.',{status:403,headers:{'Content-Type':'text/plain; charset=utf-8'}})}
 })());
});
