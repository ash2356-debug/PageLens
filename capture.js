// Find the edges of a light sheet on a darker desk. Always let the user correct them.
function suggestPage(src) {
  const full=[[0,0],[1,0],[1,1],[0,1]];
  const size=240,c=Lens.canvas(size,size),ctx=c.getContext('2d');
  ctx.imageSmoothingQuality='high';ctx.drawImage(src,0,0,size,size);
  const d=ctx.getImageData(0,0,size,size).data;
  function light(x,y){const i=(y*size+x)*4;return (d[i]+2*d[i+1]+d[i+2])/4}
  const rim=[],middle=[];
  for(let i=1;i<size-1;i+=3){
    rim.push(light(i,1),light(i,size-2),light(1,i),light(size-2,i));
    for(let j=70;j<170;j+=5)if(i>70&&i<170)middle.push(light(i,j));
  }
  const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
  const base=median(rim),paper=median(middle);
  if(paper-base<38)return full;
  const cut=base+(paper-base)*.32, best=[Infinity,Infinity,Infinity,Infinity],corners=[];
  for(let y=1;y<size-1;y++)for(let x=1;x<size-1;x++){
    if(light(x,y)<cut||light(x+1,y)<cut||light(x-1,y)<cut||light(x,y+1)<cut||light(x,y-1)<cut)continue;
    const scores=[x+y,y-x,-x-y,x-y];
    for(let i=0;i<4;i++)if(scores[i]<best[i]){
      best[i]=scores[i];corners[i]=[x/size,y/size];
    }
  }
  if(corners.length!==4)return full;
  for(let i=0;i<4;i++){
    const [x,y]=corners[i],[u,v]=corners[(i+1)%4];
    if(Math.hypot(x-u,y-v)<.42)return full;
  }
  return corners;
}
let cameraReview=false;
async function reviewPhoto(file){
  if(working||cropping||!file)return;
  const p={id:++serial,name:file.name,original:file,image:file,opts:getOptions(),valid:false,pending:true,error:'',previous:null,result:null};
  pages.push(p);
  busy(true);
  try{await loadPage(p)}finally{busy(false)}
  if(!p.valid)return;
  cameraReview=true;cropping=true;
  points=mode==='book'?suggestPage(view):[[0,0],[1,0],[1,1],[0,1]];
  controls();paintCrop();
  $('left').scrollIntoView({block:'start'});
}
function cancelCamera(){
  cameraReview=false;cropping=false;
  pages.splice(pages.indexOf(current),1);
  if(pages.length)selectPage(pages.at(-1));else reset();
}
$('fullPhoto').onclick=()=>{points=[[0,0],[1,0],[1,1],[0,1]];paintCrop()};
$('spinPhoto').onclick=()=>{
  const c=Lens.canvas(view.height,view.width),ctx=c.getContext('2d');
  ctx.translate(c.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(view,0,0);
  draw(c);c.width=c.height=1;
  points=points.map(([x,y])=>[1-y,x]);points.unshift(points.pop());paintCrop();
};
$('confirmPhoto').onclick=()=>{
  try{
    const c=Lens.rectify(view,points);
    cameraReview=false;
    current.opts=getOptions();
    transform(c);
  }catch(e){message(e.message,true)}
};
$('backPhoto').onclick=()=>$('left').scrollIntoView({block:'start'});
$('nextPhoto').onclick=()=>$('camera').click();

window.inPhotoReview=()=>cameraReview;
