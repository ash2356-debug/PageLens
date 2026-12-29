// Rebuild the service worker entirely offline after editing the site files.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.join(__dirname,'site');
const root=fs.existsSync(dir)?dir:__dirname;
const template=fs.readFileSync(path.join(__dirname,'sw-template.js'),'utf8');
function walk(folder=''){
  return fs.readdirSync(path.join(root,folder),{withFileTypes:true}).flatMap(entry=>{
    const p=(folder?folder+'/':'')+entry.name;
    if(entry.isDirectory())return ['vendor'].includes(p)?walk(p):[];
    if(entry.name.startsWith('.')||['sw.js','build-pwa.cjs','sw-template.js','README.md'].includes(p))return [];
    return [p];
  }).sort();
}
const list=walk();
const hash=crypto.createHash('sha256').update(template);
const assets=list.map(p=>{
  const bytes=fs.readFileSync(path.join(root,p));
  hash.update(p).update(bytes);
  return {path:p,size:bytes.length};
});
const version=hash.digest('hex').slice(0,16);
const source=template.replace('__VERSION__',version).replace('__ASSETS__',JSON.stringify(assets));
fs.writeFileSync(path.join(root,'sw.js'),source);
console.log('Built PageLens PWA '+version+' ('+assets.length+' assets, '+(assets.reduce((s,a)=>s+a.size,0)/1048576).toFixed(1)+' MB)');
