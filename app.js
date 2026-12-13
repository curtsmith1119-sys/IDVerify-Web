const $=id=>document.getElementById(id);let reader,active=false,audio,session=0;
const settings={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};
$('sound').checked=settings.get('sound')!=='off';$('sound').onchange=()=>settings.set('sound',$('sound').checked?'on':'off');
function tone(type){if(!$('sound').checked||!audio||type==='warn')return;const notes=type==='ok'?[880,1175]:[330,220];notes.forEach((f,i)=>{const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime+i*.19;o.frequency.value=f;g.gain.setValueAtTime(.12,t);g.gain.exponentialRampToValueAtTime(.001,t+.17);o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+.18)})}
function show(type,msg){$('result').className=type;$('result').textContent=msg;tone(type)}
function normalize(raw){return String(raw||'').replace(/\r\n/g,'\n').replace(/[\r\x1c\x1d\x1e\x1f]/g,'\n')}
function field(raw,code){const m=raw.replace(/\r\n?/g,'\n').match(new RegExp('(?:^|\\n|DL)'+code+'([^\\n]*)'));return m?.[1].trim()||null}
function date(s){if(!/^\d{8}$/.test(s||''))return null;const m=+s.slice(0,2),d=+s.slice(2,4),y=+s.slice(4);const v=new Date(y,m-1,d);return v.getFullYear()===y&&v.getMonth()===m-1&&v.getDate()===d?v:null}
function evaluate(raw,now=new Date()){raw=normalize(raw);const today=new Date(now.getFullYear(),now.getMonth(),now.getDate()),dob=date(field(raw,'DBB')),exp=date(field(raw,'DBA')),issued=date(field(raw,'DBD'));let age=dob?today.getFullYear()-dob.getFullYear()-((today.getMonth()<dob.getMonth()||(today.getMonth()===dob.getMonth()&&today.getDate()<dob.getDate()))?1:0):null;if(dob&&dob<=today&&age<21)return ['bad',`DENY — UNDER 21\nAge ${age} · DO NOT SELL OR SERVE`];if(exp&&exp<today)return ['bad','DENY — EXPIRED ID\nDo not accept this ID.'];let concerns=[];if(!raw.includes('ANSI')||!raw.includes('@'))concerns.push('Unexpected AAMVA header');if(!dob||dob>today||age>120)concerns.push('DOB missing or implausible');if(!exp)concerns.push('Expiration missing or invalid');if(issued&&(issued>today||(dob&&issued<dob)))concerns.push('Issue date inconsistent');if(!field(raw,'DAC')||!field(raw,'DCS'))concerns.push('Name fields missing');if(!/^[A-Za-z]{2}$/.test(field(raw,'DAJ')||''))concerns.push('Jurisdiction missing or unusual');return concerns.length?['warn','CHECK ID\n'+concerns.join('; ')]:['ok',`PASS — 21+\nAge ${age} · Basic checks passed. Inspect ID.`]}

let timer,stream=null,decoding=false,partialAt=0;
const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
const wasm=window.ZXingWASM;
let wasmReady=false;
if(wasm){try{Promise.resolve(wasm.prepareZXingModule({overrides:{locateFile:(p)=>'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/reader/zxing_reader.wasm'},fireImmediately:true})).then(()=>wasmReady=true).catch(()=>{})}catch{}}
function stop(){partialAt=0;session++;active=false;clearTimeout(timer);document.body.classList.remove('scanning');$('scanGuide').hidden=true;$('aim').hidden=true;$('zoom').hidden=true;const v=$('video');stream?.getTracks().forEach(t=>t.stop());stream=null;v.pause();v.srcObject=null;v.hidden=true;$('stop').hidden=true;refreshLight();$('scan').disabled=false}
window.stopIDScan=stop;
function finish(raw,token){if(!active||token!==session)return false;const result=evaluate(raw);if(result[0]==='warn'){if(!partialAt)partialAt=Date.now();return false}stop();show(...result);return true}
function wasmText(hit){if(hit.bytes?.length){return new TextDecoder('utf-8').decode(Uint8Array.from(hit.bytes))}return hit.text||''}
async function tick(token,attempt=0){
 if(!active||token!==session)return;
 if(decoding){timer=setTimeout(()=>tick(token,attempt),100);return}
 const v=$('video');if(v.readyState<2||!v.videoWidth){timer=setTimeout(()=>tick(token,attempt),100);return}
 decoding=true;
 try{
 const w=v.videoWidth,h=v.videoHeight,box=$('aim').getBoundingClientRect(),vr=v.getBoundingClientRect(),scale=Math.max(vr.width/w,vr.height/h);
 const crop=attempt%4!==3;
 const x=crop?Math.max(0,Math.floor((box.left-vr.left+(w*scale-vr.width)/2)/scale)-20):0;
 const y=crop?Math.max(0,Math.floor((box.top-vr.top+(h*scale-vr.height)/2)/scale)-20):0;
 const cw=crop?Math.min(w-x,Math.ceil(box.width/scale)+40):w,ch=crop?Math.min(h-y,Math.ceil(box.height/scale)+40):h;
 canvas.width=cw;canvas.height=ch;ctx.drawImage(v,x,y,cw,ch,0,0,cw,ch);if(attempt%4===2){const im=ctx.getImageData(0,0,cw,ch),d=im.data;for(let i=0;i<d.length;i+=4){const g=.299*d[i]+.587*d[i+1]+.114*d[i+2];const n=Math.max(0,Math.min(255,(g-128)*1.35+128));d[i]=d[i+1]=d[i+2]=n}ctx.putImageData(im,0,0)}
 if(wasmReady){try{const hits=await wasm.readBarcodes(ctx.getImageData(0,0,cw,ch),{formats:['PDF417'],tryHarder:true,maxNumberOfSymbols:1});const hit=hits.find(r=>(r.text||r.bytes?.length)&&!r.error);if(hit){if(finish(wasmText(hit),token))return;if(hit.text&&finish(hit.text,token))return}}catch{wasmReady=false}}
 if(window.ZXing&&(!wasmReady||partialAt||attempt%3===2)){try{const source=new ZXing.HTMLCanvasElementLuminanceSource(canvas);const bitmap=new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));const r=new ZXing.PDF417Reader().decode(bitmap);if(r&&finish(r.getText(),token))return}catch{}}
 if(active&&token===session&&partialAt&&Date.now()-partialAt>6000){stop();show('warn','CHECK ID — Barcode information incomplete. Rescan or inspect the physical ID manually.');return}
 }finally{decoding=false;if(active&&token===session)timer=setTimeout(()=>tick(token,attempt+1),120)}
}
$('scan').onclick=async()=>{if(active||$('scan').disabled)return;$('scan').disabled=true;try{if(!window.verifyIDAccount||!await window.verifyIDAccount())return}finally{$('scan').disabled=false}if(settings.get('disclaimer')!=='yes'){$('disclaimer').showModal();return}stop();const token=session;active=true;$('scan').disabled=true;document.body.classList.add('scanning');$('scanGuide').hidden=false;$('aim').hidden=false;$('video').hidden=false;$('stop').hidden=false;try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();await audio.resume()}catch{}try{
 const constraints={audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}}};
 let next=await navigator.mediaDevices.getUserMedia(constraints);if(token!==session){next.getTracks().forEach(t=>t.stop());return}
 stream=next;const v=$('video');v.srcObject=stream;await v.play();if(token!==session)return;
 const track=cameraTrack(),caps=track.getCapabilities?.()||{};refreshLight();
 if(caps.focusMode?.includes('continuous'))try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]})}catch{}
 if(token!==session)return;
 if(caps.zoom&&caps.zoom.max>caps.zoom.min){const z=$('zoom');z.min=caps.zoom.min;z.max=Math.min(caps.zoom.max,Math.max(caps.zoom.min,3));z.step=caps.zoom.step||0.1;z.value=track.getSettings().zoom||Math.max(1,caps.zoom.min);z.hidden=false}
 tick(token);
 }catch{if(token===session){stop();show('warn','Camera unavailable. Allow camera access in Safari and try again.')}}};
$('zoom').onchange=async()=>{const t=cameraTrack();if(t)try{await t.applyConstraints({advanced:[{zoom:Number($('zoom').value)}]})}catch{}};
$('stop').onclick=()=>{stop();show('warn','Scan cancelled — inspect ID manually.')};$('clear').onclick=()=>{stop();show('','Ready to scan')};$('info').onclick=()=>$('disclaimer').showModal();$('accept').onclick=()=>{settings.set('disclaimer','yes');$('disclaimer').close()};$('disclaimer').oncancel=e=>{if(settings.get('disclaimer')!=='yes')e.preventDefault()};window.addEventListener('pagehide',stop);if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});

const light=document.createElement('button');light.type='button';light.id='scanLight';light.hidden=true;light.textContent='Flashlight ON';light.setAttribute('aria-pressed','false');$('stop').before(light);
let lit=false,changingLight=false;
function cameraTrack(){return $('video').srcObject?.getVideoTracks()[0]}
function refreshLight(){const track=cameraTrack();light.hidden=!active||!track;if(!track||!active){lit=false;light.textContent='Flashlight ON';light.setAttribute('aria-pressed','false');return}light.disabled=changingLight;light.textContent=lit?'Flashlight OFF':'Flashlight ON';light.setAttribute('aria-pressed',String(lit))}
$('video').addEventListener('loadedmetadata',refreshLight);$('video').addEventListener('playing',refreshLight);
light.onclick=async()=>{const track=cameraTrack();if(!active||!track||changingLight)return;const token=session;changingLight=true;refreshLight();try{const caps=track.getCapabilities?.();if(caps?.torch===false||!track.applyConstraints)throw Error('unsupported');const desired=!lit;const base=track.getConstraints?.()||{};const {advanced,...rest}=base;let applied=false;for(const constraints of [{...rest,torch:{exact:desired}},{...rest,torch:desired},{...rest,advanced:[{torch:desired}]}]){try{await track.applyConstraints(constraints);if(track.getSettings?.().torch===desired){applied=true;break}}catch{}}if(token===session){if(!applied)throw Error('Torch not confirmed');lit=desired}}catch{if(token===session)alert('The camera did not confirm flashlight activation. Try Safari directly, or use external lighting. Camera: '+(track.label||'unknown')+'; torch capability: '+JSON.stringify(track.getCapabilities?.().torch??'not reported'))}finally{changingLight=false;refreshLight()}};
