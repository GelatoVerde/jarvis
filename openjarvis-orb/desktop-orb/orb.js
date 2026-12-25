(() => {
  if (window.ojOrb || !['tauri.localhost','localhost'].includes(location.hostname)) return;
  window.ojOrb = true;
  const theme=document.createElement('style');
  theme.textContent=`
    ::highlight(oj-pending) {color:transparent;text-shadow:none;background-color:transparent}
    .group.mb-6 .prose,
    .group.mb-6 .prose :is(p,li,blockquote,h1,h2,h3,h4,strong,em,td,th):not(pre *,code *) {
      color:#c1e3ff !important;
      text-shadow:0 0 3px rgba(108,210,255,.32),0 0 10px rgba(47,166,255,.28);
      line-height:1.72;
      letter-spacing:.012em;
      -webkit-font-smoothing:antialiased;
    }
    :is(.light,[data-theme="light"]) .group.mb-6 .prose,
    :is(.light,[data-theme="light"]) .group.mb-6 .prose :is(p,li,blockquote,h1,h2,h3,h4,strong,em,td,th) { color:#205072 !important }
    .group.mb-6 .prose :is(pre,code,a,kbd) { text-shadow:none }
  `;
  document.head.append(theme);
  const sky = document.createElement('div');
  sky.setAttribute('aria-hidden','true');
  sky.style.cssText='position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:-1;display:grid;place-items:center';
  const core = document.createElement('div');
  core.style.cssText='position:absolute;width:96%;height:96%;background:radial-gradient(closest-side,#64faff80,#00aaff42 34%,transparent 100%);opacity:.28;transition:opacity 850ms ease-out';
  sky.append(core);
  const halo=document.createElement('div');
  halo.style.cssText='position:absolute;pointer-events:none;opacity:0;background:radial-gradient(circle,#a4ffff99 0%,#44eaff77 21%,#009cff38 43%,transparent 69%);transition:opacity 900ms ease-out';
  sky.append(halo);
  const envelope=document.createElement('div');
  envelope.style.cssText='position:absolute;inset:0;background:inherit';
  halo.style.backgroundColor='transparent';
  envelope.style.background=halo.style.background;
  halo.style.background='none';
  halo.append(envelope);
  const breath=envelope.animate([
    {transform:'scale(.81)',opacity:.46},
    {transform:'scale(1)',opacity:.92}
  ],{duration:1500,direction:'alternate',iterations:Infinity,easing:'ease-in-out'});
  breath.pause();
  halo.addEventListener('transitionend',()=>{if(!fadeTimer)breath.pause()});
  const surface=document.createElementNS('http://www.w3.org/2000/svg','svg');
  surface.setAttribute('viewBox','-500 -500 1000 1000');
  surface.style.cssText='position:absolute;pointer-events:none;opacity:.22;fill:none';
  sky.append(surface);
  // Project each circle independently. Shared geometry keeps the glow aligned.
  const rings=[];
  for(let i=0;i<12;i++){
    const orbit=document.createElementNS(surface.namespaceURI,'g');
    const radius=260+i*21;
    const ring=document.createElementNS(surface.namespaceURI,'circle');
    ring.setAttribute('r',radius);
    ring.setAttribute('stroke',i%2?'#1ebbee':'#68edff');
    ring.setAttribute('stroke-width',i%2?'2.2':'3.1');
    const pattern=i%2?[2,6,2,6,17,6]:[54,6,8,6,23,5];
    const circumference=2*Math.PI*radius;
    const period=pattern.reduce((a,b)=>a+b,0);
    const unit=circumference/Math.round(circumference/period)/period;
    ring.setAttribute('stroke-dasharray',pattern.map(v=>v*unit).join(' '));
    if(i%2===0){
      const glow=ring.cloneNode();
      glow.setAttribute('stroke-width','10');
      glow.setAttribute('stroke-opacity','.18');
      glow.setAttribute('stroke-linecap','round');
      orbit.append(glow);
    }
    orbit.append(ring);
    surface.append(orbit);
    rings.push({orbit,circumference});
  }
  let raf=0,lastPaint=0,clock=0,rate=1,coast=0,startRate=1;
  function render(now){
    raf=0;
    if(hidden || document.hidden || !chat)return;
    raf=requestAnimationFrame(render);
    const elapsed=now-lastPaint;
    if(elapsed<(streaming || audio.size ? 32 : 48))return;
    lastPaint=now;
    if(coast){
      const t=Math.min(1,(now-coast)/2400);
      rate=startRate+(1-startRate)*t*t*(3-2*t);
      if(t===1)coast=0;
    }
    clock+=Math.min(elapsed,68)*rate/1000;
    rings.forEach(({orbit,circumference},i)=>{
      const phase=(clock+13.711*i)*Math.PI/(24+i*1.7);
      const tilt=.16+i*.011+(.77-i*.02)*(.5-.5*Math.cos(phase));
      const angle=i*137.5+clock*360*(i%3?-1:1)/(420+i*13);
      orbit.setAttribute('transform','rotate('+angle+') scale(1 '+tilt+')');
      const offset=clock*circumference*(i%2?-1:1)/(32+i*2);
      orbit.setAttribute('stroke-dashoffset',offset.toFixed(2));
    });
  }
  function schedule(){
    cancelAnimationFrame(raf);
    lastPaint=performance.now();
    raf=requestAnimationFrame(render);
  }
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.style.cssText='color:var(--color-text-tertiary);font-size:12px;padding:4px 10px';
  let hidden=localStorage.ojOrbHidden==='1';
  let count=0, chat, row, streaming=false, previous='', fadeTimer;
  const audio=new Set();
  function speed(){
    if(streaming && !previous){rate=2.88;coast=0}
    else if(rate>1 && !coast){startRate=rate;coast=performance.now()}
  }
  function resize(){
    const size=Math.min(sky.clientWidth,sky.clientHeight)*.99;
    halo.style.width=halo.style.height=size*.38+'px';
    surface.style.width=surface.style.height=size+'px';
    schedule();
  }
  const observer=new ResizeObserver(resize);
  function refresh(){
    toggle.textContent=hidden?'Show orb':'Hide orb';
    sky.style.display=hidden?'none':'grid';
    schedule();
    speed();
  }
  toggle.onclick=()=>{
    hidden=!hidden;
    localStorage.ojOrbHidden=hidden?'1':'0';
    refresh();
  };
  window.Audio=class extends window.Audio {
    constructor(...args){
      super(...args);
      for(const event of ['playing','pause','ended','waiting','error']){
        this.addEventListener(event,()=>{
          if(event==='playing')audio.add(this);
          else audio.delete(this);
          speed();
          core.style.transitionDuration=audio.size?'360ms':'950ms';
          if(!fadeTimer || audio.size) core.style.opacity=audio.size?'.72':'.28';
        });
      }
    }
  };
  function pulse(){
    if(hidden || document.hidden || audio.size)return;
    clearTimeout(fadeTimer);
    breath.play();
    halo.style.transitionDuration='480ms';
    halo.style.opacity='.84';
    core.style.transitionDuration='320ms';
    core.style.opacity='.30';
    fadeTimer=setTimeout(()=>{
      fadeTimer=null;
      halo.style.transitionDuration='1050ms';
      halo.style.opacity='0';
      core.style.transitionDuration='950ms';
      core.style.opacity=audio.size?'.72':'.28';
    },550);
  }
  // Paint only the revealed prefix. React retains the full Markdown tree.
  const typing = window.CSS?.highlights && window.Highlight &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;

  let shown=0, target='', frame=0, stamp=0, answer;
  let pace=48, lastChunk=0, buffered=0;
  function resetTyping(){
    cancelAnimationFrame(frame);
    frame=0;
    pace=48;lastChunk=buffered=0;
    shown=0;
    target='';
    stamp=0;
    answer=null;
    window.CSS?.highlights?.delete('oj-pending');
  }
  function paint(){
    const walker=document.createTreeWalker(answer,NodeFilter.SHOW_TEXT);
    let offset=Math.floor(shown);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(offset>=node.length){offset-=node.length;continue}
      const range=document.createRange();
      range.setStart(node,offset);
      range.setEnd(answer,answer.childNodes.length);
      CSS.highlights.set('oj-pending',new Highlight(range));
      return;
    }
    CSS.highlights.delete('oj-pending');
  }
  function tick(now){
    frame=0;
    if(document.hidden){resetTyping();return}
    if(!answer?.isConnected){CSS.highlights.delete('oj-pending');return}
    const elapsed=Math.min(60,now-stamp);
    stamp=now;
    const pending=target.length-shown;
    const rate=streaming ? Math.max(24,pace+(pending-10)*2.6) : Math.max(90,pending*7);
    const before=Math.floor(shown);
    shown+=elapsed*rate/1000;
    if(shown>=target.length){
      shown=target.length;
      CSS.highlights.delete('oj-pending');
      return;
    }
    const index=Math.floor(shown);
    if(index && index<target.length && /[\uD800-\uDBFF]/.test(target[index-1]))shown=index+1;
    if(Math.floor(shown)!==before)paint();
    frame=requestAnimationFrame(tick);
  }
  function reveal(element,active){
    if(!typing || document.hidden){resetTyping();return}
    if(!element)return;
    const value=element.textContent;
    if(!active && !frame)return;
    if(element===answer && value===target)return;
    const now=performance.now();
    if(active && value.length>target.length){
      if(!lastChunk)lastChunk=now;
      buffered+=value.length-target.length;
      const windowMs=now-lastChunk;
      if(windowMs>=350){
        pace=.6*pace+.4*Math.min(180,buffered*1000/windowMs);
        lastChunk=now;
        buffered=0;
      }
    }
    // Markdown can replace the whole tree when emphasis or lists close.
    // Keep already visible text visible across those replacements.
    if(target && !value.startsWith(target)){
      shown=Math.min(value.length,shown);
    }
    answer=element;
    target=value;
    if(shown>=target.length){CSS.highlights.delete('oj-pending');return}
    paint();
    if(!frame){
      stamp=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  const levels=['Off','Minimal','Low','Medium','High','Very High','Extra High','Max'];
  const budgets=[0,256,512,1024,2048,4096,8192,-1];
  const control=document.createElement('label');
  control.style.cssText='display:flex;align-items:center;gap:8px;margin-left:auto;font-size:12px;color:var(--color-text-secondary);flex-wrap:wrap';
  const slider=document.createElement('input');
  slider.type='range';
  slider.min='0';
  slider.max='7';
  slider.step='1';
  slider.value=String(budgets.includes(Number(localStorage.ojThinking))?budgets.indexOf(Number(localStorage.ojThinking)):4);
  slider.style.cssText='width:clamp(90px,12vw,180px);accent-color:#21c9df;cursor:pointer';
  const level=document.createElement('span');
  level.style.cssText='min-width:76px;color:#49cde4;font-weight:600';
  control.append('Reasoning',slider,level);
  function labelLevel(){
    const i=Number(slider.value);
    level.textContent=levels[i];
    control.title=i===7?'Uncapped within the available context':budgets[i]+' reasoning tokens';
    slider.setAttribute('aria-valuetext',levels[i]);
    localStorage.ojThinking=slider.value;
  }
  slider.oninput=labelLevel;
  labelLevel();
  const originalFetch=window.fetch.bind(window);
  window.fetch=function(url,options){
    if(options?.method==='POST' && typeof options.body==='string' && String(url).endsWith('/v1/chat/completions')){
      const data=JSON.parse(options.body);
      if(data.model==='qwen4-35b-a3b-atx' && data.stream){
        const headers=new Headers(options.headers);
        const limit=budgets[Number(slider.value)];
        headers.set('X-OJ-Thinking',String(limit));
        data.max_tokens=Math.min(143360,(data.max_tokens || 4096)+(limit===-1?32768:limit));
        options={...options,headers,body:JSON.stringify(data)};
      }
    }
    return originalFetch(url,options);
  };
  function update(){
    const input=document.querySelector('textarea[placeholder^="Message OpenJarvis"],textarea[placeholder^="Pick a model"]');
    if(!input){
      resetTyping();
      observer.disconnect();
      sky.remove();
      toggle.remove();
      chat=null;
      cancelAnimationFrame(raf);
      speed();
      streaming=false;
      return;
    }
    row=input.parentElement;
    const root=row.parentElement.parentElement;
    if(chat!==root){
      chat=root;
      chat.style.position='relative';
      chat.style.isolation='isolate';
      const list=chat.querySelector('.overflow-y-auto');
      if(list){
        list.style.scrollBehavior='auto';
        list.style.overflowAnchor='none';
      }
      chat.prepend(sky);
      chat.children[1].prepend(toggle);
      observer.observe(sky);
      refresh();
    }
    const bar=row.parentElement.firstElementChild?.firstElementChild;
    if(bar && bar!==row && control.parentElement!==bar)bar.append(control);
    const active=!!row.querySelector('[title="Stop generating"]');
    if(!active && !streaming)return;
    const answers=chat.querySelectorAll('.group.mb-6');
    const latest=answers[answers.length-1];
    const prose=latest?.querySelector('.prose');
    if(active && !streaming)resetTyping();
    if(!active || !latest?.querySelector('[title^="Read aloud"]'))reveal(prose,active);
    const content=prose?.textContent || '';
    const words=content.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*(?=[^\p{L}\p{N}]|$)/gu) || [];
    const completed=words.length-Number(active && /[\p{L}\p{N}]$/u.test(content));
    if((active || streaming) && completed>count && content.startsWith(previous))pulse();
    count=active?completed:0;
    streaming=active;
    previous=active?content:'';
    speed();
  }
  new MutationObserver(update).observe(document.body,{childList:true,subtree:true,characterData:true});
  document.addEventListener('visibilitychange',refresh);
  update();
})();