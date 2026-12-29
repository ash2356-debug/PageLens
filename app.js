'use strict';
const $=id=>document.getElementById(id);
const view=$('view'),output=$('output'),modes=[...document.querySelectorAll('[data-mode]')];
const titles={book:'Add your book pages',notebook:'Add your notebook pages',diagram:'Add a diagram'};
const hints={book:'Drop or paste photos here, or choose files.',notebook:'Use clear ink. Joined handwriting can be tricky.',diagram:'Read labels and captions, one per line.'};
const engines={dual:'Dual scan',tess:'Tesseract',pp:'PaddleOCR'};
let pages=[], current=null, working=false, cropping=false, reviewing=false, active=null, interrupted=false;
let mode='book', lineNo=0, serial=0;
const settings=['method','light','lines','split'];
const getOptions=()=>({mode,method:$('method').value,light:$('light').checked,lines:$('lines').checked,split:$('split').checked});
function showMode(key){
  mode=key;$('dualMode').hidden=key!=='book';
  for(const btn of modes){
    const k=btn.dataset.mode;
    btn.setAttribute('aria-pressed',k===key?'true':'false');
    $('art-'+k).style.display=k===key?'':'none';
  }
  $('prompt').textContent=titles[key];$('hint').textContent=hints[key];
  $('splitLabel').hidden=key!=='book';$('linesLabel').hidden=key!=='notebook';
  $('example').textContent=key==='book'?'Try a sample page':key==='notebook'?'Try sample notes':'Try a sample diagram';
}
function applyOptions(opts){
  showMode(opts.mode);
  $('method').value=opts.method;
  for(const k of settings.slice(1))$(k).checked=opts[k];
}
function precisionHint(){$('precisionHint').hidden=$('method').value!=='dual'}
function changed(){
  precisionHint();
  if(current){
    current.opts=getOptions();
    message('Press Rescan to apply the new settings.');
  }
}
for(const m of modes)m.onclick=()=>{
  if(m.dataset.mode===mode)return;
  showMode(m.dataset.mode);
  $('method').value=mode==='book'?'dual':'auto';$('split').checked=false;
  changed();
};
for(const s of settings)$(s).onchange=changed;
function message(text,warning=false){
  $('message').textContent=text;$('message').classList.toggle('problem',warning);
}
function note(text){$('note').textContent=text}
function exportText(){
  return $('scope').value==='all'&&pages.length>1?pages.map(p=>p.result?.text||'').join('\n\n'):output.value;
}
function count(){
  const n=(output.value.match(/\S+/g)||[]).length;
  $('count').textContent=n+(n===1?' word':' words');
  $('copyBtn').disabled=$('save').disabled=working||!exportText().trim();
}
function renderPages(){
  $('pages').replaceChildren();
  pages.forEach((p,i)=>{
    const button=document.createElement('button'),dot=document.createElement('span');
    const state=p.error?'needs review':p.pending?'pending':p.result?.text?'scanned':'empty';
    dot.className='dot '+(p.error?'warn':p.pending?'':p.result?.text?'ok':'warn');
    button.append(dot,'Page '+(i+1));button.title=p.name+' · '+state;
    button.setAttribute('aria-label','Page '+(i+1)+', '+state);
    button.setAttribute('aria-current',p===current?'true':'false');
    button.disabled=working||cropping;
    button.onclick=()=>selectPage(p);
    $('pages').append(button);
    if(p===current){
      const nav=$('pages');
      if(button.offsetLeft-nav.offsetLeft+button.offsetWidth>nav.clientWidth+nav.scrollLeft)
        nav.scrollLeft=button.offsetLeft-nav.offsetLeft-nav.clientWidth+button.offsetWidth;
      if(button.offsetLeft-nav.offsetLeft<nav.scrollLeft)nav.scrollLeft=button.offsetLeft-nav.offsetLeft;
    }
  });
}
function controls(){
  precisionHint();
  const preview=cropping&&window.inPhotoReview?.();
  $('confirmPhoto').hidden=!preview;$('applyCrop').hidden=!!preview;
  $('spinPhoto').hidden=!preview;
  $('phoneNav').hidden=working||cropping||!current?.result;
  document.body.classList.toggle('hasPage',!!current);
  document.body.classList.toggle('aiming',cropping);
  document.body.classList.toggle('scanning',working);
  const has=!!current, pos=pages.indexOf(current), lock=working||cropping;
  const result=current?.result;
  for(const el of [...modes,...document.querySelectorAll('#start button,#settings input,#settings select,#tools button,#manage button,#tray .row button,#clear,#rescan,#review,#previous')])el.disabled=lock;
  $('manage').hidden=$('tray').hidden=$('clear').hidden=!has;
  $('earlier').hidden=$('later').hidden=pages.length<2;
  $('earlier').disabled=lock||pos===0;
  $('later').disabled=lock||pos===pages.length-1;
  $('scope').hidden=pages.length<2;if(pages.length<2)$('scope').value='current';
  $('resume').hidden=working||!pages.some(p=>p.pending);
  $('format').hidden=$('start').hidden=has;
  $('stage').hidden=!has||!current.valid;
  $('tools').hidden=!has||cropping||!current.valid;
  $('settings').hidden=cropping;
  $('corners').hidden=$('editCrop').hidden=!cropping;
  $('rescan').hidden=!has||working;
  $('activity').hidden=!working;
  $('restore').hidden=!has||current.image===current.original;
  $('source').textContent=has?'Page '+(pos+1)+' of '+pages.length:'Source image';
  $('previous').hidden=!current?.previous;
  $('info').hidden=!result?.kind;
  $('used').textContent=result?.kind?engines[result.kind]:'';
  $('review').hidden=reviewing||!result?.lines.length||!current.valid||result.image!==current.image;
  $('inspect').hidden=!reviewing;
  const flags=result?.lines.filter(l=>l.low).length||0;
  $('review').textContent=flags?'Review lines · '+flags+' flagged':'Review lines';
  $('uncertain').hidden=!flags;
  output.readOnly=!has||working||cropping;
  renderPages();count();
}
function busy(value){
  working=value;
  if(value){closeReview();$('progressLabel').textContent='Opening photo…';document.querySelector('#activity progress').value=0;message('')}
  controls();
}
function showResult(){
  closeReview();
  const r=current?.result;
  $('additional').hidden=!r?.extra?.length;
  $('additional').open=false;
  $('extraLines').replaceChildren();
  if(r?.extra?.length){
    $('extraTitle').textContent='Check '+r.extra.length+' unmatched lines';
    for(const l of r.extra){
      const b=document.createElement('button');b.textContent=l.text;
      b.onclick=()=>{
        if(output.readOnly)return;
        const pos=output.selectionStart;
        output.setRangeText((pos?'\n':'')+l.text+'\n',pos,pos,'end');
        output.dispatchEvent(new Event('input'));b.disabled=true;
      };
      $('extraLines').append(b);
    }
  }
  output.value=r?.text||'';output.scrollTop=0;
  note(!current?'Review and edit the text before saving.':r?.edited?'Edited in this tab. Save a copy to keep it.':r?.text?'Check names, numbers and symbols before saving.':'Edit here or try another reader.');
  controls();
  if(current?.error)message(current.error,true);
  else if(r?.oneReader)message('Only one reader returned text. Check against the photo.',true);
  else if(r?.fallback)message('Retried with '+engines[r.kind]+' instead.',true);
  else if(r?.partial)message('One side returned no text. Crop that page and scan it separately.',true);
  else if(r?.kind)message(r.mode==='notebook'?'Check handwriting carefully. Try cropping unclear lines.':r.mode==='diagram'?'Labels are listed as text. Check their order against the image.':'Scan complete. Try the other reader to compare.');
  else if(current?.pending)message('Ready to scan.');else message('');
}
function draw(c){
  view.width=c.width;view.height=c.height;
  view.getContext('2d',{willReadFrequently:true}).drawImage(c,0,0);
}
function blobOf(c){
  return new Promise((resolve,reject)=>c.toBlob(blob=>blob?resolve(blob):reject(Error('Image too large.')),'image/png'));
}
// Keep the queue as compressed files. Decode only the selected page.
async function loadPage(p){
  current=p;applyOptions(p.opts);
  p.valid=false;
  view.width=view.height=1;
  showResult();message('');
  const url=URL.createObjectURL(p.image);
  try{
    const img=new Image();img.src=url;await img.decode();
    const w=img.naturalWidth,h=img.naturalHeight;
    if(w<12||h<12)throw Error('Small image');
    const scale=Math.min(1,3200/Math.max(w,h),Math.sqrt(6500000/(w*h)));
    view.width=Math.round(w*scale);view.height=Math.round(h*scale);
    const ctx=view.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,view.width,view.height);
    ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,view.width,view.height);
    p.valid=true;
  }catch{
    p.error='Cannot read this photo. Try a JPEG, PNG or WebP image.';p.pending=false;
  }finally{URL.revokeObjectURL(url)}
  showResult();
}
async function selectPage(p){
  if(working||cropping||!p||p===current)return;
  busy(true);
  try{await loadPage(p)}finally{busy(false)}
}
async function scanOne(p,index,total){
  const abort=new AbortController();active=abort;
  const update=(percent,label)=>{
    const head=total>1?(index+1)+' / '+total+' · ':'';
    $('progressLabel').textContent=head+label+' · '+percent+'%';
    document.querySelector('#activity progress').value=percent;
  };
  let timer;
  const cancel=new Promise((_,reject)=>{
    abort.signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
    timer=setTimeout(()=>abort.abort(),p.opts.method==='dual'?600000:300000);
  });
  try{
    const data=await Promise.race([Lens.read(view,p.opts,abort.signal,update),cancel]);
    p.pending=false;
    if(!data.text.trim()){
      p.error='No text detected. Crop closer or try another reader.'+(p.result?.text?' Earlier text kept.':'');return;
    }
    if(p.result?.text)p.previous=p.result;
    p.result={...data,mode:p.opts.mode,image:p.image,opts:{...p.opts},edited:false};
    p.error='';
  }catch(err){
    Lens.release();
    if(interrupted){p.pending=true;p.error='Stopped. Choose Scan pending to continue.'}
    else{
      p.pending=false;
      console.warn(String(err).slice(0,200));
      p.error=location.protocol==='file:'&&!Lens.embedded?'Open PageLens-Pro.html from the offline package.':'Reader failed. Try a smaller crop or change the reader.'+(p.result?.text?' Earlier text kept.':'');
    }
  }finally{clearTimeout(timer);active=null;showResult()}
}
async function run(list){
  if(!list.length||working||cropping)return;
  interrupted=false;busy(true);if(matchMedia('(max-width:780px)').matches)$('left').scrollIntoView({block:'start'});
  try{
    for(const [i,p] of list.entries()){
      if(interrupted)break;
      if(current!==p||!p.valid)await loadPage(p);
      if(interrupted)break;
      if(p.valid)await scanOne(p,i,list.length);
    }
    if(interrupted)message('Stopped. Scanned pages are still available.');
    else if(list.length>1){
      const n=list.filter(p=>p.error||p.result?.partial).length;
      message(n?n+' of '+list.length+' pages need checking. Select a page to review.':list.length+' pages scanned. Select any page to review.',!!n);
    }
  }finally{busy(false)}
  if(matchMedia('(max-width:780px)').matches&&!interrupted){
    const target=current?.result?.text&&!current.error?'result':'left';
    $(target).scrollIntoView({block:'start'});
  }
}
$('stop').onclick=()=>{interrupted=true;active?.abort()};
$('resume').onclick=()=>run(pages.filter(p=>p.pending));
$('rescan').onclick=()=>run([current]);
function add(files){
  if(working||cropping||!files.length)return;
  const list=Array.from(files).map(file=>({
    id:++serial,name:file.name||'page-'+serial,original:file,image:file,opts:getOptions(),
    valid:false,pending:true,error:'',previous:null,result:null
  }));
  pages.push(...list);
  if(pages.length>1)$('scope').value='all';
  run(list);
}
for(const [picker,buttons] of [['files',['upload','add']],['camera',['take','moreCam']]]){
  for(const id of buttons)$(id).onclick=()=>$(picker).click();
  $(picker).onchange=()=>{const files=Array.from($(picker).files);$(picker).value='';if(files.length===1&&(picker==='camera'||matchMedia('(max-width:780px)').matches))reviewPhoto(files[0]);else add(files)};
}
document.addEventListener('paste',e=>{
  const photos=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));
  if(photos.length){e.preventDefault();add(photos)}
});
document.ondragover=e=>e.preventDefault();document.ondrop=e=>e.preventDefault();
$('drop').ondragover=()=>$('drop').classList.add('over');
$('drop').ondragleave=()=>$('drop').classList.remove('over');
$('drop').ondrop=e=>{$('drop').classList.remove('over');add(e.dataTransfer.files)};
function move(delta){
  const i=pages.indexOf(current),j=i+delta;
  if(j<0||j>=pages.length)return;
  [pages[i],pages[j]]=[pages[j],pages[i]];controls();
}
$('earlier').onclick=()=>move(-1);$('later').onclick=()=>move(1);
function reset(){
  Lens.release();pages=[];current=null;view.width=view.height=1;
  $('detail').width=$('detail').height=1;
  $('copyArea').value='';showResult();
}
$('remove').onclick=()=>{
  if(!confirm('Remove this page and its text?'))return;
  const i=pages.indexOf(current);pages.splice(i,1);
  if(!pages.length)reset();else selectPage(pages[Math.min(i,pages.length-1)]);
};
$('clear').onclick=()=>{if(confirm('Clear all photos and text in this tab? Save any text you need first.'))reset()};
$('previous').onclick=async()=>{
  const p=current;
  if(!p?.previous||working)return;
  busy(true);
  [p.result,p.previous]=[p.previous,p.result];p.image=p.result.image;p.opts={...p.result.opts};p.error='';p.pending=false;
  try{await loadPage(p);note('Showing the other result. Switch back anytime before rescanning.')}finally{busy(false)}
};
output.oninput=()=>{
  if(!current)return;
  if(!current.result)current.result={text:'',lines:[],image:current.image,opts:{...current.opts},mode,kind:null};
  current.result.edited=true;current.result.text=output.value;
  note('Edited in this tab. Save a copy to keep it.');count();
};
$('scope').onchange=()=>{count();note($('scope').value==='all'?'Pages will be joined in the order shown.':'Only this page will be included.')};
function confirmIncomplete(){
  if($('scope').value!=='all'||pages.length<2)return true;
  const n=pages.filter(p=>p.pending||p.error||p.result?.partial||!p.result?.text.trim()).length;
  return !n||confirm(n+' page(s) may be incomplete. Continue with the available text?');
}
$('copyBtn').onclick=async()=>{
  if(!confirmIncomplete())return;
  const text=exportText();
  try{await navigator.clipboard.writeText(text);note('Text copied.')}
  catch{
    $('copyArea').value=text;$('copyFallback').showModal();$('copyArea').focus();$('copyArea').select();
    try{if(document.execCommand('copy')){$('copyFallback').close();note('Text copied.')}}catch{}
  }
};
$('save').onclick=()=>{
  if(!confirmIncomplete())return;
  const link=document.createElement('a');
  const multiple=pages.length>1&&$('scope').value==='all';
  link.href=URL.createObjectURL(new Blob([exportText()],{type:'text/plain;charset=utf-8'}));
  link.download=multiple?'PageLens-pages.txt':(current.name.replace(/\.[^.]*$/,'')||'page')+'.txt';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  note('Text file prepared. Check your downloads.');
};
$('guideBtn').onclick=()=>$('guide').showModal();
$('closeGuide').onclick=()=>$('guide').close();
$('closeCopy').onclick=()=>$('copyFallback').close();
$('copyFallback').onclose=()=>{$('copyArea').value=''};

// Line review uses the reader's original coordinates, independent of subsequent text edits.
function closeReview(){
  reviewing=false;$('inspect').hidden=$('outline').hidden=true;
}
function reviewLine(n){
  const r=current.result,items=r.lines;
  if(!items.length)return;
  lineNo=(n+items.length)%items.length;
  const l=items[lineNo],w=view.width,h=view.height;
  $('lineNum').textContent='Line '+(lineNo+1)+' / '+items.length+(l.low?' · Check this line':'');
  $('lineText').textContent=l.text;
  const x=Math.max(0,l.x-.009),y=Math.max(0,l.y-.006);
  const width=Math.max(.002,Math.min(1-x,l.w+.018)),height=Math.max(.002,Math.min(1-y,l.h+.012));
  Object.assign($('outline').style,{left:x*100+'%',top:y*100+'%',width:width*100+'%',height:height*100+'%'});
  $('outline').hidden=false;
  const c=$('detail');
  c.width=Math.max(1,Math.round(width*w));c.height=Math.max(1,Math.round(height*h));
  c.getContext('2d').drawImage(view,x*w,y*h,width*w,height*h,0,0,c.width,c.height);
  let cursor=0,start=-1;
  for(let i=0;i<=lineNo;i++){
    start=output.value.indexOf(items[i].text,cursor);
    if(start>=0)cursor=start+items[i].text.length;
  }
  $('choice').hidden=!l.alternate;
  if(l.alternate){
    $('otherText').textContent=l.alternate;
    const snapshot=output.value;
    $('swapLine').disabled=start<0||snapshot.split(l.text).length!==2;
    $('swapLine').textContent=$('swapLine').disabled?'Edit this line manually':'Use other reading';
    $('swapLine').onclick=()=>{
      if(output.value!==snapshot||output.readOnly||!reviewing||current.result!==r){note('Text changed. Open this line again to compare.');return}
      output.setRangeText(l.alternate,start,start+l.text.length,'end');
      [l.text,l.alternate]=[l.alternate,l.text];output.dispatchEvent(new Event('input'));reviewLine(lineNo);
    };
  }
  if(start>=0){
    output.setSelectionRange(start,cursor);
    const lines=output.value.slice(0,start).split('\n').length;
    output.scrollTop=Math.max(0,(lines-3)*31);
  }
  $('prevLine').disabled=$('nextLine').disabled=items.length<=1;
}
$('review').onclick=()=>{
  reviewing=true;controls();const i=current.result.lines.findIndex(l=>l.low);reviewLine(Math.max(0,i));
};
$('prevLine').onclick=()=>reviewLine(lineNo-1);
$('nextLine').onclick=()=>reviewLine(lineNo+1);
$('uncertain').onclick=()=>{
  const items=current.result.lines;
  for(let n=1;n<=items.length;n++)if(items[(lineNo+n)%items.length].low){reviewLine(lineNo+n);break}
};
$('doneReview').onclick=()=>{closeReview();controls()};
$('zoom').onclick=()=>{
  const c=$('big');c.width=view.width;c.height=view.height;c.getContext('2d').drawImage(view,0,0);
  c.classList.remove('large');$('sizeBtn').textContent='Zoom in';$('viewer').showModal();
};
$('closeViewer').onclick=()=>$('viewer').close();
$('viewer').onclose=()=>{$('big').width=$('big').height=1};
$('sizeBtn').onclick=()=>{
  const big=$('big').classList.toggle('large');$('sizeBtn').textContent=big?'Fit image':'Zoom in';
};
async function transform(c){
  closeReview();cropping=false;
  const p=current;
  busy(true);
  try{
    const next=c?await blobOf(c):p.original;
    p.image=next;p.error='';p.pending=true;
    if(c){draw(c);p.valid=true}
    else await loadPage(p);
  }catch(err){message('Could not prepare that image. Try a smaller crop.',true);return}
  finally{busy(false)}
  await run([p]);
}
$('turn').onclick=()=>{
  const c=Lens.canvas(view.height,view.width),ctx=c.getContext('2d');
  ctx.translate(c.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(view,0,0);
  transform(c);
};
$('restore').onclick=()=>transform(null);
let points=[],drag=null;
const layer=$('editCrop');
function paintCrop(){
  const xy=points.map(([a,b])=>[a*100,b*100].join(','));
  $('boundary').setAttribute('points',xy.join(' '));
  $('shade').setAttribute('d','M0,0H100V100H0Z M'+xy.join(' L')+' Z');
  [...layer.querySelectorAll('button')].forEach((b,i)=>{
    b.style.left=points[i][0]*100+'%';b.style.top=points[i][1]*100+'%';
  });
}
const clamp=x=>Math.max(0,Math.min(1,x));
for(const [i,name] of ['top left','top right','bottom right','bottom left'].entries()){
  const b=document.createElement('button');
  b.className='handle';b.dataset.corner=i;
  b.setAttribute('aria-label','Move '+name+' corner with arrow keys');
  b.onkeydown=e=>{
    const keys={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const diff=keys[e.key];if(!diff)return;
    e.preventDefault();points[i]=points[i].map((v,j)=>clamp(v+diff[j]*(e.shiftKey ? .04 : .005)));paintCrop();
  };
  layer.append(b);
}
$('crop').onclick=()=>{
  closeReview();cropping=true;message('');
  points=[[.035,.035],[.965,.035],[.965,.965],[.035,.965]];
  controls();paintCrop();
};
function cropPoint(e){
  const r=layer.getBoundingClientRect();
  return [clamp((e.clientX-r.left)/r.width),clamp((e.clientY-r.top)/r.height)];
}
layer.onpointerdown=e=>{
  if(!e.isPrimary)return;
  const corner=e.target.dataset.corner;
  drag=corner===undefined?{anchor:cropPoint(e)}:{corner:Number(corner)};
  layer.setPointerCapture(e.pointerId);
};
layer.onpointermove=e=>{
  if(!drag||!e.isPrimary)return;
  const [x,y]=cropPoint(e);
  if(drag.anchor){
    const [u,v]=drag.anchor,x0=Math.min(x,u),x1=Math.max(x,u),y0=Math.min(y,v),y1=Math.max(y,v);
    points=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
  }else points[drag.corner]=[x,y];
  paintCrop();
};
layer.onlostpointercapture=layer.onpointerup=layer.onpointercancel=()=>{drag=null};
$('cancelCrop').onclick=()=>{if(cameraReview){cancelCamera();return}cropping=false;controls();message('')};
$('applyCrop').onclick=()=>{
  try{const c=Lens.rectify(view,points);$('split').checked=false;current.opts=getOptions();transform(c)}
  catch(err){message(err.message,true)}
};

// The examples are rasterized locally and passed to exactly the same pipeline as a photo.
async function sample(){
  if(working)return;
  busy(true);
  let file;
  try{
    const c=Lens.canvas(1200,900),ctx=c.getContext('2d');
    ctx.fillStyle='#fffef9';ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='#17233e';
    if(mode==='book'){
      function bookPage(offset){
        ctx.font='bold 54px Georgia, serif';ctx.fillText('Binary search',offset+90,151);
        ctx.font='41px Georgia, serif';
        ['Imagine a shelf of books in alphabetical order.',
        'Start with the middle book and read its title.',
        'If the title you want comes earlier, search the',
        'left half. Otherwise, search the right half.',
        'Each step removes half the remaining books.',
        'Stop when you find the title or the shelf is empty.'].forEach((s,i)=>ctx.fillText(s,offset+90,258+i*75));
      }
      if($('split').checked){
        c.width=2400;ctx.fillStyle='#fffef9';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#17233e';
        bookPage(0);
        ctx.font='bold 54px Georgia, serif';ctx.fillText('Practice question',1290,151);
        ctx.font='41px Georgia, serif';ctx.fillText('Try finding a book on a shelf of 128 books.',1290,258);
        ctx.fillText('How many comparisons will you need?',1290,333);
      }else bookPage(0);
    }else if(mode==='notebook'){
      const handwriting=new FontFace('SampleNotes',await Lens.asset('vendor/caveat.woff2'));
      await handwriting.load();document.fonts.add(handwriting);
      ctx.fillStyle='#b7d1f1';
      for(let y=82;y<900;y+=101)ctx.fillRect(0,y,1200,3);
      ctx.fillStyle='#f0b3af';ctx.fillRect(98,0,3,900);
      ctx.fillStyle='#183587';ctx.font='68px SampleNotes';
      ['Computer networks','A router connects two networks.','A switch connects devices.','Check the cables first.','Draw the network diagram.'].forEach((s,i)=>ctx.fillText(s,130,178+i*101));
      document.fonts.delete(handwriting);
    }else{
      ctx.textAlign='center';ctx.font='bold 50px Arial';ctx.fillText('Data flow',600,93);
      ctx.font='45px Arial';ctx.lineWidth=4;
      ['Input','Process','Output'].forEach((s,i)=>{
        const y=165+i*255;
        ctx.fillStyle=['#e8edff','#e6fbf1','#fff1d8'][i];ctx.strokeStyle='#4e6496';
        ctx.fillRect(316,y,568,125);ctx.strokeRect(316,y,568,125);
        ctx.fillStyle='#17233e';ctx.fillText(s,600,y+78);
        if(i<2){
          ctx.beginPath();ctx.moveTo(600,y+125);ctx.lineTo(600,y+236);ctx.lineTo(581,y+215);
          ctx.moveTo(600,y+236);ctx.lineTo(619,y+215);ctx.stroke();
        }
      });
    }
    file=new File([await blobOf(c)],mode+'-sample.png',{type:'image/png'});
  }catch(err){console.warn(err);message('Sample unavailable. Choose a photo instead.',true)}
  finally{busy(false)}
  if(file)add([file]);
}
$('example').onclick=sample;
if(Lens.embedded)$('local').textContent='Offline';
if(!Lens.embedded&&location.protocol==='file:')message('Open PageLens-Pro.html from the backup for local scanning.',true);
if(Lens.embedded&&!('DecompressionStream'in window))message('Use a current version of Chrome or Edge for this offline file.',true);
controls();
