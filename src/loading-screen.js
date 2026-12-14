// Render the corona once. One continuous arc reveals it as the scene loads.
export function paintCorona(canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const size=canvas.width, radius=size/6;
  const image=ctx.createImageData(size,size);
  // Sample a continuous profile around the limb so the streamers taper
  // independently and wrap without a visible seam.
  const profile=new Float32Array(2048);
  for(let i=0;i<profile.length;i++){
    const a=i/profile.length*2*Math.PI;
    profile[i]=.94+.23*Math.cos(2*a+1.2)+.14*Math.sin(5*a)
      +.08*Math.cos(13*a)+.052*Math.sin(33*a)+.038*Math.cos(74*a)+.025*Math.sin(185*a);
  }
  const {data}=image;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dx=(x+.5-size/2)/radius,dy=(y+.5-size/2)/radius;
    const d=Math.sqrt(dx*dx+dy*dy)-1;
    if(d<0||d>2)continue;
    const angle=Math.atan2(dy,dx)/(2*Math.PI)+.5;
    const reach=profile[Math.floor(angle*profile.length)%profile.length];
    const falloff=1+d*6/reach;
    const light=158/(falloff*falloff)+100/(1+d*72)+44/(1+d*2.8);
    const offset=4*(y*size+x);
    data[offset]=data[offset+1]=data[offset+2]=255;
    data[offset+3]=light*Math.min(1,2-d);
  }
  ctx.putImageData(image,0,0);
}

export function setLoadingProgress(value) {
  const progress = document.querySelector('#loadingProgress');
  const percent = Math.max(progress.value, Math.min(100, Math.max(0, value)));
  progress.value = percent;
  document.getElementById('loadingScreen').style.setProperty('--eclipse-arc',percent*1.8+'deg');
}

export function revealScene(screen,onComplete) {
  screen.classList.add('revealing');
  // Fade the loader to black before revealing the rendered scene.
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){screen.hidden=true;onComplete?.();return;}
  const done=()=>{
    screen.removeEventListener('transitionend',onTransition);
    window.clearTimeout(fallback);
    if(!screen.classList.contains('revealing'))return;
    screen.hidden=true;
    onComplete?.();
  };
  const onTransition=event=>{
    if(event.target===screen&&event.propertyName==='opacity')done();
  };
  const fallback=window.setTimeout(done,950);
  screen.addEventListener('transitionend',onTransition);
}

export function setLoadingFailure(message) {
  document.querySelector('#loadingStatus').textContent = message;
  const screen=document.querySelector('#loadingScreen');
  screen.classList.add('failed');
  screen.classList.remove('revealing');
  document.querySelector('#loadingProgress').hidden = true;
}
