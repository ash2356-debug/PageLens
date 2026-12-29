// Runs in a dedicated worker. Model weights and runtime are supplied by the app.
let recognizer;
async function init({mjs,wasm,dict,det,rec}){
  ort.env.wasm.numThreads=1;
  const blobURL=(data,type)=>URL.createObjectURL(new Blob([data],{type}));
  ort.env.wasm.wasmPaths={mjs:blobURL(mjs,'text/javascript'),wasm:blobURL(wasm,'application/wasm')};
  ort.env.logLevel='error';
  // The distributed list contains an empty row after the ideographic space.
  // Blank is class 0, added separately by the CTC decoder. Keep literal spaces.
  const chars=exports.parseRecognitionDictionary(new TextDecoder().decode(dict)).filter(s=>s.length);
  if(chars.length!==18384||chars.at(-1)!==' ')throw Error('Character table mismatch');
  try{
    recognizer=await exports.PaddleOcrService.createInstance({
      ort,modelPreset:'PP-OCRv5_mobile',
      detection:{modelBuffer:det.buffer},
      recognition:{modelBuffer:rec.buffer,charactersDictionary:chars}
    });
  }finally{
    for(const url of Object.values(ort.env.wasm.wasmPaths))URL.revokeObjectURL(url);
  }
}
self.onmessage=async({data})=>{
  try{
    if(data.assets){
      await init(data.assets);
      postMessage({ready:true});
      return;
    }
    const {image,mode}=data;
    const results=await recognizer.recognize(image,{
      detection:{maxSideLength:mode==='diagram'?1280:1024,boxScoreThreshold:mode==='book'?0.55:0.44},
      onProgress({type,progress}){
        const frac=progress.total?progress.current/progress.total:0;
        postMessage({fraction:type==='det'?frac*.38:.38+frac*.62});
      }
    });
    postMessage({results:results.map(({box,text,confidence})=>({
      text:text.trim(),score:Math.round(confidence*100),
      x:box.x/image.width,y:box.y/image.height,w:box.width/image.width,h:box.height/image.height
    })).filter(line=>line.text)});
  }catch(error){postMessage({err:String(error)})}
};
