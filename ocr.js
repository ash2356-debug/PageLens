'use strict';
const Lens=(()=>{
  const embedded=!!document.getElementById('assets');
  const decoder=new TextDecoder();
  const stopped=()=>new DOMException('Scan stopped','AbortError');
  const guard=signal=>{if(signal.aborted)throw stopped()};
  // The portable HTML has compressed local blobs. The installable build uses same-origin files.
  async function asset(name){
    if(!embedded){
      if(location.protocol==='file:')throw Error('Use the standalone HTML for local files.');
      const response=await fetch('./'+name,{credentials:'omit',mode:'same-origin'});
      if(!response.ok)throw Error('Missing offline asset: '+name);
      return new Uint8Array(await response.arrayBuffer());
    }
    const tag=document.getElementById('file-'+name);
    if(!tag)throw Error('Missing embedded file: '+name);
    const raw=atob(tag.textContent.trim());
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    if(!tag.hasAttribute('data-compressed'))return bytes;
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const vendor=name=>asset('vendor/'+name);
  const canvas=(w,h)=>{
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));
    return c;
  };
  function prepare(src,opts,kind,index,total){
    const w=src.width/total, h=src.height, largest=Math.max(w,h);
    const scale=kind==='tess'?Math.min(2,Math.max(1,1440/largest)):Math.min(2,Math.max(1,1150/largest),2350/largest);
    const c=canvas(w*scale,h*scale),ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(src,index*w,0,w,h,0,0,c.width,c.height);
    const fade=opts.mode==='notebook'&&opts.lines;
    if(!opts.light&&!fade)return c;
    const ink=ctx.getImageData(0,0,c.width,c.height),p=ink.data;
    if(opts.light){
      // Approximate the colour of the paper with a small smoothed copy.
      const small=canvas(c.width/55,c.height/55);
      small.getContext('2d').drawImage(c,0,0,small.width,small.height);
      ctx.drawImage(small,0,0,c.width,c.height);
      const bg=ctx.getImageData(0,0,c.width,c.height).data;
      for(let i=0;i<p.length;i+=4){
        const ratio=(p[i]+2*p[i+1]+p[i+2])/Math.max(100,bg[i]+2*bg[i+1]+bg[i+2]);
        p[i]=p[i+1]=p[i+2]=310*ratio-45;
      }
    }
    // Suppress pale horizontal rows only. Retain dark pen strokes crossing a rule.
    if(fade)for(let y=0;y<c.height;y++){
      const start=y*c.width*4, end=start+c.width*4;
      let ruled=0;
      for(let i=start;i<end;i+=4){
        const v=(p[i]+2*p[i+1]+p[i+2])/4;
        if(v>=125&&v<242)ruled++;
      }
      if(ruled>c.width*0.38)for(let i=start;i<end;i+=4){
        const v=(p[i]+2*p[i+1]+p[i+2])/4;
        if(v>120)p[i]=p[i+1]=p[i+2]=Math.min(255,120+(v-120)*2.1);
      }
    }
    ctx.putImageData(ink,0,0);
    return c;
  }
  let tess=null, neural=null, report=()=>{};
  function release(){
    neural?.terminate();neural=null;
    tess?.terminate();tess=null;
  }
  async function initTess(signal){
    if(tess)return;
    release();
    const [core,worker,eng]=await Promise.all(['tesseract-core-lstm.wasm.js','worker.min.js','eng.traineddata.gz'].map(vendor));
    guard(signal);
    // Tesseract.js 6.0.1: initialize with the language name, not its raw embedded bytes.
    const lookup='return"string"==typeof t?t:t.data})).join("+")';
    const script=decoder.decode(worker);
    if(!script.includes(lookup))throw Error('Unexpected Tesseract.js worker version');
    const corrected=script.replace(lookup,lookup.replace('t.data','t.code'));
    const path=URL.createObjectURL(new Blob([core,'\n;\n',corrected],{type:'text/javascript'}));
    try{
      const job=await Tesseract.createWorker([{code:'eng',data:eng}],1,{
        workerPath:path,workerBlobURL:false,cacheMethod:'none',
        logger:m=>{if(!signal.aborted&&m.status==='recognizing text')report(m.progress)},
        errorHandler:err=>console.error('OCR problem',String(err).slice(0,160))
      });
      if(signal.aborted){job.terminate();throw stopped()}
      tess=job;
    }finally{URL.revokeObjectURL(path)}
  }
  function ask(message,transfers){
    return new Promise((resolve,reject)=>{
      neural.onmessage=({data})=>{
        if(data.err)reject(Error(data.err));
        else if('fraction' in data)report(data.fraction);
        else resolve(data.results);
      };
      neural.onerror=e=>reject(Error(e.message||'Reader stopped'));
      neural.postMessage(message,transfers);
    });
  }
  async function initPP(signal){
    if(neural)return;
    release();
    const [runtime,paddle,handler]=await Promise.all([vendor('ort.wasm.min.js'),vendor('paddle.cjs'),asset('neural.js')]);
    guard(signal);
    const obj=URL.createObjectURL(new Blob([runtime,'\n;var exports={};\n',paddle,'\n;',handler],{type:'text/javascript'}));
    try{neural=new Worker(obj)}finally{URL.revokeObjectURL(obj)}
    const assets={};
    const files={dict:'dict.txt',det:'det.ort',rec:'rec.onnx',wasm:'ort-wasm-simd-threaded.wasm',mjs:'ort-wasm-simd-threaded.mjs'};
    for(const [id,name] of Object.entries(files)){assets[id]=await vendor(name);guard(signal)}
    await ask({assets},Object.values(assets).map(a=>a.buffer));
  }
  async function recognize(c,kind,mode,block=false){
    if(kind==='pp'){
      const image=c.getContext('2d').getImageData(0,0,c.width,c.height);
      const lines=await ask({image,mode},[image.data.buffer]);
      return {lines,text:lines.map(l=>l.text).join('\n')};
    }
    const psm={book:block?'6':'3',notebook:'6',diagram:'11'}[mode];
    const {data}=await tess.recognize(c,{rotateAuto:mode!=='diagram',tessedit_pageseg_mode:psm},{text:true,blocks:true});
    const lines=[];
    for(const block of data.blocks||[])for(const para of block.paragraphs||[])for(const l of para.lines||[]){
      if(!l.text.trim())continue;
      const {x0,x1,y0,y1}=l.bbox;
      const low=l.words?.some(w=>w.confidence<65);
      lines.push({text:l.text.trim(),score:Math.round(l.confidence),low,
        x:x0/c.width,y:y0/c.height,w:(x1-x0)/c.width,h:(y1-y0)/c.height});
    }
    return {text:mode==='diagram'&&lines.length?lines.map(l=>l.text).join('\n'):data.text.trim(),lines};
  }
  // Sharpen ink in the second pass. Compare against the original to avoid
  // promoting noise in clean page margins. Only a byte per pixel is needed.
  function enhance(c){
    const ctx=c.getContext('2d'),w=c.width,h=c.height;
    const image=ctx.getImageData(0,0,w,h),p=image.data;
    const gray=new Uint8ClampedArray(w*h);
    for(let i=0;i<gray.length;i++)gray[i]=(p[4*i]+2*p[4*i+1]+p[4*i+2])/4;
    for(let y=2;y<h-2;y++)for(let i=y*w+2;i<(y+1)*w-2;i++){
      const v=gray[i],bg=(gray[i-2]+gray[i+2]+gray[i-w*2]+gray[i+w*2]+gray[i-w-1]+gray[i-w+1]+gray[i+w-1]+gray[i+w+1])/8;
      const delta=Math.abs(v-bg)>3?(v-bg)*1.2:0;
      p[i*4]=p[i*4+1]=p[i*4+2]=(v+delta-195)*1.18+195;
    }
    ctx.putImageData(image,0,0);
  }
  // A poor full-page segmentation may lose words. Re-read the weak lines
  // individually at a size suitable for character recognition.
  async function rescue(src,r,signal,update){
    const weak=r.lines.filter(l=>l.score<84||l.low).sort((a,b)=>a.score-b.score).slice(0,10);
    if(!weak.length)return;
    report=()=>{};
    for(const [i,l] of weak.entries()){
      guard(signal);
      update(39+Math.round(8*i/weak.length),'Rechecking line '+(i+1)+' of '+weak.length);
      const w=src.width,h=src.height;
      const margin=Math.max(4,l.h*h*.34);
      const x=Math.max(0,l.x*w-margin),y=Math.max(0,l.y*h-margin);
      const sw=Math.min(w-x,l.w*w+2*margin),sh=Math.min(h-y,l.h*h+2*margin);
      if(sh<6||sw/sh<1.1)continue;
      const factor=Math.min(3,2600/sw,84/sh);
      const c=canvas(sw*factor+24,sh*factor+24),ctx=c.getContext('2d',{willReadFrequently:true});
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
      ctx.drawImage(src,x,y,sw,sh,12,12,sw*factor,sh*factor);
      enhance(c);
      try{
        const {data}=await tess.recognize(c,{tessedit_pageseg_mode:'7'},{text:true});
        guard(signal);
        const value=data.text.trim();
        if(!value||value===l.text||value.length<.85*l.text.length||value.length>1.3*l.text.length)continue;
        if(data.confidence>=87&&data.confidence>=l.score+6&&r.text.split(l.text).length===2&&
          (l.text.match(/\b\d+\b/g)||[]).join('/')===(value.match(/\b\d+\b/g)||[]).join('/')){
          r.text=r.text.replace(l.text,()=>value);
          l.alternate=l.text;l.initialScore=l.score;l.text=value;l.score=data.confidence;l.low=true;
        }else if(data.confidence>=80){l.alternate=value;l.low=true}
      }finally{c.width=c.height=1}
    }
  }
  function pairLines(first,second){
    // Match one-to-one by position, rather than by line number. A missing
    // heading or two columns must not shift later pairings by a line.
    const used=new Set();
    let cursor=0,combined='',matched=0;
    for(const l of first.lines){
      let best=null,fit=0;
      for(const a of second.lines){
        if(used.has(a))continue;
        const dx=Math.min(a.x+a.w,l.x+l.w)-Math.max(a.x,l.x);
        const dy=Math.abs(a.y+a.h/2-l.y-l.h/2)/Math.max(l.h,a.h,.0001);
        if(dx<.60*Math.max(a.w,l.w)||dy>.52)continue;
        const cost=dx/Math.max(a.w,l.w)-dy*.7;
        if(cost>fit){fit=cost;best=a}
      }
      const at=first.text.indexOf(l.text,cursor);
      if(!best){l.low=true; if(at>=0){combined+=first.text.slice(cursor,at+l.text.length);cursor=at+l.text.length}continue}
      used.add(best);matched++;
      const old=l.text;
      if(best.text!==old){
        const original=l.alternate;
        l.alternate=best.text;
        // Preserve the book layout and avoid replacing numbers or equations.
        // Only adopt the other engine's full line when the first read was weak.
        const digits=t=>t.match(/\b\d+\b/g)?.join('|')||'';
        // Where three candidates align, accept a token changed by the
        // isolated-line retry only if it agrees with at least one other pass.
        const tokens=t=>t.trim().split(/\s+/);
        const base=original?tokens(original):[],retry=tokens(old),other=tokens(best.text);
        let agreed=false;
        if(at>=0&&base.length===retry.length&&retry.length===other.length&&base.length){
          const voted=retry.map((token,i)=>base[i]===other[i]?other[i]:token).join(' ');
          if(voted!==old&&digits(voted)===digits(old)){
            l.text=voted;l.alternate=old;agreed=true;
          }
        }
        if(!agreed&&at>=0&&(l.initialScore??l.score)<76&&best.score>=95&&best.text.length>=old.length*.84&&best.text.length<=old.length*1.16&&digits(old)===digits(best.text)&&!/[=<>+*/]/.test(old)&&/^[\x20-\x7e‘’“”–—]+$/.test(best.text)){
          l.alternate=old;l.text=best.text;
        }
        l.low=true;
      }
      if(at>=0){combined+=first.text.slice(cursor,at)+l.text;cursor=at+old.length}
    }
    first.text=combined+first.text.slice(cursor);
    first.compared=matched;
    first.extra=second.lines.filter(l=>!used.has(l)&&l.score>=65);
    first.kind='dual';
    return first;
  }
  async function read(src,opts,signal,update){
    if(opts.mode!=='book'||opts.method!=='dual')return single(src,opts,signal,update);
    let a,b;
    const stage=(start,amount,label)=>(percent,what)=>update(Math.round(start+amount*percent),label+' · '+what);
    try{
      a=await single(src,{...opts,method:'tess'},signal,stage(0,.39,'1/2'));
    }catch(e){guard(signal);release()}
    guard(signal);
    if(a?.text)try{await rescue(src,a,signal,update)}catch{guard(signal)}
    try{
      b=await single(src,{...opts,method:'pp',sharpen:true},signal,stage(47,.52,'2/2'));
    }catch(e){guard(signal);release();if(!a?.text)throw e}
    guard(signal);
    if(!a?.text||!b?.text){
      const r=a?.text?a:b||a;
      r.oneReader=true;
      return r;
    }
    return pairLines(a,b);
  }
  async function single(src,opts,signal,update){
    let kind=opts.method==='auto'?(opts.mode==='book'?'tess':'pp'):opts.method;
    const count=opts.mode==='book'&&opts.split?2:1;
    async function run(){
      update(3,'Opening '+(kind==='tess'?'Tesseract':'PaddleOCR'));
      if(kind==='tess')await initTess(signal);else await initPP(signal);
      guard(signal);
      const parts=[],lines=[];
      for(let i=0;i<count;i++){
        const name=count===1?'Reading text':i?'Reading right page':'Reading left page';
        report=f=>update(Math.round(9+90*(i+Math.min(1,f))/count),name);
        report(0);
        const c=prepare(src,opts,kind,i,count);
        if(opts.sharpen)enhance(c);
        let r;
        try{
          r=await recognize(c,kind,opts.mode);
          guard(signal);
          if(kind==='tess'&&opts.mode==='book'&&opts.method==='auto'){
            const quality=page=>{
              let credit=0,total=0;
              for(const l of page.lines){
                const weight=l.text.length;
                total+=weight;
                credit+=weight*(l.score-(l.low?10:0));
              }
              return total?credit/total:0;
            };
            const first=quality(r);
            if(!r.text||first<84||r.lines.some(l=>l.score<48)){
              update(92,'Checking unclear text');
              report=()=>{};
              try{
                const alt=await recognize(c,kind,opts.mode,true);
                if(alt.text&&(!r.text||(quality(alt)>first+2&&alt.text.length>=r.text.length*.88)))r=alt;
              }catch{guard(signal)}
            }
          }
        }finally{c.width=c.height=1}
        guard(signal);parts.push(r.text);
        for(const line of r.lines){
          line.x=(line.x+i)/count;line.w/=count;
          line.low=!!line.low||line.score<(opts.mode==='book'?83:88);
          lines.push(line);
        }
      }
      return {text:parts.filter(Boolean).join('\n\n'),lines,kind,partial:count===2&&parts.some(p=>!p)};
    }
    try{
      const first=await run();
      if(first.text||opts.method!=='auto')return first;
      kind=kind==='tess'?'pp':'tess';
      const second=await run();second.fallback=true;return second;
    }
    catch(error){
      guard(signal);release();
      if(opts.method!=='auto')throw error;
      console.warn('Trying the alternate reader.',String(error).slice(0,160));
      kind=kind==='pp'?'tess':'pp';
      const result=await run();result.fallback=true;return result;
    }
  }
  // Transform the unit square to the user's quadrilateral and bilinearly sample
  // the photograph. The estimate preserves the longer of the opposite sides.
  function rectify(src,vertices){
    const v=vertices.map(([x,y])=>[x*(src.width-1),y*(src.height-1)]);
    const dist=(a,b)=>Math.hypot(v[a][0]-v[b][0],v[a][1]-v[b][1]);
    const width=Math.max(dist(0,1),dist(3,2)),height=Math.max(dist(0,3),dist(1,2));
    const scale=Math.min(1,3200/Math.max(width,height),Math.sqrt(6500000/(width*height)));
    if(width<22||height<20)throw Error('Select a larger area.');
    for(let i=0;i<4;i++){
      const [x,y]=v[i],[s,t]=v[(i+1)%4],[u,z]=v[(i+2)%4];
      if((s-x)*(z-y)-(t-y)*(u-x)<width*height*.025)throw Error('Keep the four corners in order and spread them apart.');
    }
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=v;
    const dx=x0-x1+x2-x3,dy=y0-y1+y2-y3;
    const a=x1-x2,b=x3-x2,c=y1-y2,d=y3-y2,det=a*d-b*c;
    const g=(dx*d-b*dy)/det,h=(a*dy-dx*c)/det;
    const xU=x1-x0+g*x1,xV=x3-x0+h*x3,yU=y1-y0+g*y1,yV=y3-y0+h*y3;
    const dest=canvas(width*scale,height*scale),ctx=dest.getContext('2d');
    const {width:W,height:H}=src,raw=src.getContext('2d').getImageData(0,0,W,H).data;
    const im=ctx.createImageData(dest.width,dest.height),p=im.data;
    let n=0;
    for(let row=0;row<dest.height;row++){
      const t=row/(dest.height-1);
      for(let col=0;col<dest.width;col++){
        const u=col/(dest.width-1),k=1/(g*u+h*t+1);
        const X=Math.min(W-1.0001,Math.max(0,(x0+xU*u+xV*t)*k));
        const Y=Math.min(H-1.0001,Math.max(0,(y0+yU*u+yV*t)*k));
        const ix=Math.floor(X),iy=Math.floor(Y),f=X-ix,r=Y-iy;
        let o=4*(iy*W+ix),z=o+4*W;
        for(let ch=0;ch<3;ch++,o++,z++)p[n++]=(1-r)*(raw[o]*(1-f)+raw[o+4]*f)+r*(raw[z]*(1-f)+raw[z+4]*f);
        p[n++]=255;
      }
    }
    ctx.putImageData(im,0,0);return dest;
  }
  return {asset,embedded,canvas,release,read,rectify};
})();
