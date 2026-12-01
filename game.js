(() => {
  'use strict';
  const canvas = document.getElementById('arena');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Gameplay uses elapsed simulation seconds; each shot has one unambiguous interception lane.
  const size = 680, center = size / 2, portR = 256, guardR = 66;
  const TAU = Math.PI * 2, sector = TAU / 6;
  const angle = lane => lane * sector - Math.PI / 2;
  const wrap = lane => ((lane % 6) + 6) % 6;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const point = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
  const colors = {mint:'#79ffe0', mintLight:'#d0fff4', coral:'#ff896f', gold:'#ffcf78', ink:'#0a101c'};
  const koreanText = {
    'First Light':'첫 번째 빛', 'Crosscurrent':'교차 파동', 'The Crown':'왕관',
    'PERFECT':'정밀 반사', 'HULL HIT':'코어 피격', 'HULL LOST':'코어 파손', 'HULL +1':'내구도 +1', 'CROWN':'왕관', 'SEALS':'봉인', 'RIFT OPEN':'균열 개방', 'SEAL CLAIMED':'봉인 획득'
  };
  const translate = value => document.documentElement?.lang === 'ko' ? (koreanText[value] ?? value) : value;
  const directions = ['N','NE','SE','S','SW','NW'];
  const reducedQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : {matches:false};
  const encounters = [
    {name:'First Light', tip:'Face the incoming arrow.', start:0, flight:1.92,
      beats:[2.95,5.5,7.9,10.2,12.5,14.65,16.8], lanes:[0,1,2,5,4,1,0]},
    {name:'Crosscurrent', tip:'Shift flips the shield across the arena.', start:18.2, flight:1.65,
      beats:[2.55,4.5,6.45,8.1,9.85,11.45,13.05,14.6,16.2,17.7], lanes:[0,3,4,1,2,5,0,3,2,5]},
    {name:'The Crown', tip:'Reflect ten shots to break the Crown.', start:37.1, flight:1.55,
      beats:[2.85,4.7,6.4,8.0,9.72,11.25,12.79,14.25,15.8,17.22,18.68,20.25,21.8,23.45],
      lanes:[5,2,3,0,1,4,5,2,1,4,3,0,2,5]}
  ];

  function readStorage(key, fallback){
    try {return localStorage.getItem(key) ?? fallback;} catch {return fallback;}
  }
  function writeStorage(key, value){
    try {localStorage.setItem(key,String(value));} catch {}
  }
  const bestKey = 'hex-shift-hero.best.v1', muteKey = 'hex-shift-hero.mute.v1';
  let best = Math.max(0,Number(readStorage(bestKey,0)) || 0);
  let muted = readStorage(muteKey,'false') === 'true';
  let phase = 'ready', wave = 0, clock = 0, age = 0, lane = 0, visualLane = 0, goalLane = 0;
  let score = 0, lives = 3, combo = 0, longest = 0, blocked = 0, perfects = 0, crownHits = 0;
  let seals = 0, sealAt = -10;
  let shots = [], sparks = [], ripples = [], scrawls = [], reflections = [];
  let lastInput = -10, impact = 0, hurt = 0, shiftFlash = 0, announceAt = -10, endingAt = null;
  let frameAt = null, lastEmit = 0, sound = null, paintRatio = 1;
  const stats = () => {
    const next = phase === 'playing' ? shots.find(s => !s.done && clock >= s.tell) : null;
    return {phase, score, lives, wave:wave+1, totalWaves:3, time:Math.floor(clock), best, muted, combo,
      lane, targetLane: next?.lane ?? null, timeToImpact: next ? Math.max(0,next.hit-clock) : null,
      title:encounters[wave].name, tip:encounters[wave].tip,
      cue:next ? directions[next.lane] : '', blocked, longest, perfects, seals, totalSeals:3, crownHits, crownTarget:10};
  };
  function emit(){window.dispatchEvent(new CustomEvent('hexshift:state',{detail:stats()}));}
  function unlock(){
    if (muted) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      sound ||= new AC();
      if (sound.state === 'suspended') sound.resume().catch(()=>{});
    } catch {}
  }
  function tone(hz, duration, volume, delay=0, type='sine', end=hz) {
    if (!sound || muted || sound.state !== 'running') return;
    try {
      const t = sound.currentTime + delay;
      const osc = sound.createOscillator(), gain = sound.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(hz,t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20,end),t+duration);
      gain.gain.setValueAtTime(.0001,t);
      gain.gain.exponentialRampToValueAtTime(volume,t+.009);
      gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
      osc.connect(gain); gain.connect(sound.destination); osc.start(t); osc.stop(t+duration+.01);
      osc.onended = () => {osc.disconnect(); gain.disconnect();};
    } catch {}
  }
  function chord(notes, base=.06){
    notes.forEach((note,i)=>tone(note,.23,base,i*.077,'triangle'));
  }

  function start(){
    unlock();
    phase='playing'; wave=0; clock=0; lane=0; visualLane=0; goalLane=0; combo=0; score=0;
    lives=3; longest=0; blocked=0; perfects=0; crownHits=0; seals=0; sealAt=-10;
    sparks=[]; ripples=[]; scrawls=[]; reflections=[]; lastInput=-10;
    impact=0; hurt=0; shiftFlash=0; announceAt=0; endingAt=null; frameAt=null;
    shots = encounters.flatMap((w,idx)=>w.beats.map((b,i)=>{
      const hit=w.start+b;
      return {lane:w.lanes[i], wave:idx, hit, launch:hit-w.flight, tell:hit-w.flight-.45, done:false, warned:false, last:i===w.beats.length-1};
    }));
    chord([220,330,440],.04); emit();
  }
  function turn(step){
    if (phase!=='playing' || endingAt!==null || !Number.isFinite(step)) return;
    const n = Math.trunc(step);
    if (!n) return;
    lane=wrap(lane+n); goalLane+=n; lastInput=clock;
    if (Math.abs(n)===3) {
      shiftFlash=.36; ripple(0,0,38,95,colors.mint,.3); tone(175,.16,.047,0,'triangle',440);
    } else {
      tone(280+lane*22,.082,.034,0,'triangle');
    }
    emit();
  }
  function shift(){turn(3);}
  function pause(){
    if (phase==='playing') {phase='paused'; frameAt=null; emit();}
    else if (phase==='paused') {unlock(); phase='playing'; frameAt=null; emit();}
  }
  function mute(){
    muted=!muted; writeStorage(muteKey,muted);
    if (!muted) {unlock(); tone(525,.15,.05);}
    emit(); return muted;
  }
  function finish(result){
    phase=result;
    if (score>best) {best=score;writeStorage(bestKey,best);}
    if(result==='won') chord([330,440,550,660,880]);
    else {tone(160,.3,.06,0,'triangle',75);tone(95,.33,.05,.2,'sine',50);}
    emit();
  }
  function ripple(x,y,from,to,color,life){
    ripples.push({x,y,from,to,color,life,max:life});
  }
  function burst(x,y,color,count,strength){
    if (reducedQuery.matches) count=Math.min(count,4);
    for (let i=0;i<count;i++){
      const a=Math.random()*TAU, v=strength*(.25+Math.random()*.85), life=.21+Math.random()*.42;
      sparks.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,color,life,max:life,r:1.1+Math.random()*2.7});
    }
  }
  function caption(label,color,x,y){
    scrawls.push({label,color,x,y,life:.72,max:.72});
  }
  function collectSeal(){
    seals++; sealAt=clock;
    const tint=[colors.mint,'#93caff',colors.gold][seals-1];
    ripple(0,0,30,150,tint,.68);
    chord([392,494,seals===3?784:587],.034);
  }
  function resolve(s){
    s.done=true;
    const a=angle(s.lane), [x,y]=point(guardR,a);
    if(lane===s.lane){
      const precise=clock-lastInput<=.34;
      blocked++; combo++; longest=Math.max(longest,combo); if(precise)perfects++;
      const gain=100+Math.min(9,combo-1)*10+(precise?50:0);
      score+=gain; impact=.26;
      if(s.wave===2) crownHits++;
      reflections.push({lane:s.lane,life:.35,max:.35,boss:s.wave===2});
      burst(x,y,colors.mint,16,135); ripple(x,y,3,29,colors.mint,.23);
      if(precise) caption('PERFECT',colors.gold,x*.72,y*.72-14);
      const note=[330,392,440,494,554,659][(combo-1)%6];
      tone(note,.16,.065,0,'triangle'); tone(note*1.5,.16,.038,.045);
      if(crownHits>=10 && endingAt===null) {
        collectSeal(); endingAt=clock+1.55;
        shots.forEach(o=>o.done=true);
        ripple(0,0,guardR,portR+15,colors.gold,.65);
        score+=lives*200;
      }
    } else {
      lives--; combo=0; hurt=.46; burst(0,0,colors.coral,21,168); ripple(0,0,18,110,colors.coral,.42);
      caption(lives?'HULL HIT':'HULL LOST',colors.coral,0,-83);
      tone(105,.22,.085,0,'sawtooth',45);
      if(lives<=0) finish('lost');
    }
    if(s.last && s.wave<2 && lives>0)collectSeal();
    emit();
  }
  function evolve(dt){
    age+=dt;
    if(phase==='playing'){
      clock+=dt;
      if(wave<2 && clock>=encounters[wave+1].start){
        wave++; announceAt=clock;
        if(lives<3) {lives++; caption('HULL +1',colors.mint,0,-82);}
        chord(wave===2?[180,225,270]:[294,392,494],.045); emit();
      }
      for(const s of shots){
        if(s.done || s.wave!==wave) continue;
        if(!s.warned && clock>=s.tell) {
          s.warned=true; tone(s.wave===2?145:170,.085,.019,0,'triangle');
        }
        if(clock>=s.hit){
          resolve(s);
          if(phase!=='playing'||endingAt!==null)break;
        }
      }
      if(endingAt!==null && clock>=endingAt)finish('won');
      if(clock-lastEmit>.12 || lastEmit>clock){lastEmit=clock;emit();}
    }
    if(phase==='paused')return;
    visualLane+=(goalLane-visualLane)*(1-Math.exp(-dt*28));
    impact=Math.max(0,impact-dt);hurt=Math.max(0,hurt-dt);shiftFlash=Math.max(0,shiftFlash-dt);
    sparks=sparks.filter(p=>{p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=Math.exp(-3*dt);p.vy*=Math.exp(-3*dt);return p.life>0;});
    ripples=ripples.filter(p=>(p.life-=dt)>0); scrawls=scrawls.filter(p=>(p.life-=dt)>0);
    reflections=reflections.filter(p=>{
      p.life-=dt;
      if(p.life>0)return true;
      const [x,y]=point(portR,angle(p.lane));
      burst(x,y,p.boss?colors.gold:colors.mint,12,105);ripple(x,y,9,30,p.boss?colors.gold:colors.mint,.27);
      return false;
    });
  }

  function line(x,y,X,Y,color,width=1){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.stroke();
  }
  function ring(x,y,r,color,width=1,from=0,to=TAU){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.arc(x,y,r,from,to);ctx.stroke();
  }
  function circle(x,y,r,color){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
  }
  function poly(points,fill,stroke=null,width=1){
    ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);
    ctx.closePath();
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
  }
  function hex(r,rotation=0){return Array.from({length:6},(_,i)=>point(r,angle(i)+rotation));}
  function label(text,x,y,color,pixels=10,align='center',weight='600'){
    ctx.font=weight+' '+pixels+'px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(translate(text),x,y);
  }

  // Fixed pseudo-random decoration keeps gameplay legible and scene captures reproducible.
  let seed=35051;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const stars=Array.from({length:128},()=>({x:rand()*size,y:rand()*size,r:.45+rand()*.95,alpha:.15+rand()*.37}));
  const scenic=document.createElement('canvas'); scenic.width=size;scenic.height=size;
  const bg=scenic.getContext('2d');
  function drawBackdrop(){
    const g=bg.createRadialGradient(center,center,12,center,center,450);
    g.addColorStop(0,'#172c36');g.addColorStop(.52,'#10202f');g.addColorStop(1,'#090f1b');
    bg.fillStyle=g;bg.fillRect(0,0,size,size);
    for(const s of stars){bg.fillStyle='rgba(167,220,232,'+s.alpha+')';bg.fillRect(s.x,s.y,s.r,s.r);}
    bg.save();bg.translate(center,center);bg.lineJoin='round';
    for(const r of [75,111,147,183,219,255,274]){
      const p=hex(r);bg.beginPath();bg.moveTo(...p[0]);p.slice(1).forEach(v=>bg.lineTo(...v));bg.closePath();
      bg.lineWidth=r===274?1.5:1;bg.strokeStyle=r===274?'#33515d':'#203845';bg.stroke();
    }
    for(let i=0;i<6;i++){
      const a=angle(i), [ux,uy]=point(1,a), tx=-uy,ty=ux;
      bg.beginPath();
      for(const edge of [-1,1]){
        bg.moveTo(ux*guardR+tx*edge*6,uy*guardR+ty*edge*6);
        bg.lineTo(ux*portR+tx*edge*13,uy*portR+ty*edge*13);
      }
      bg.lineWidth=1;bg.strokeStyle='#29434c';bg.stroke();
      for(let r=94;r<=226;r+=22){
        const w=r%2?3:2;
        bg.fillStyle='#3b555e';bg.fillRect(ux*r-w/2,uy*r-w/2,w,w);
      }
      const boundary=a+sector/2;
      const p=point(85,boundary),q=point(245,boundary);
      bg.beginPath();bg.setLineDash([2,9]);bg.moveTo(...p);bg.lineTo(...q);bg.strokeStyle='#29404b';bg.stroke();bg.setLineDash([]);
    }
    // Machined index ticks on the outer casing.
    for(let i=0;i<144;i++){
      const a=i/144*TAU, major=i%12===0;
      const p=point(287,a),q=point(major?297:290,a);
      bg.strokeStyle=major?'#536b73':'#283e4c';bg.lineWidth=major?1.8:1;
      bg.beginPath();bg.moveTo(...p);bg.lineTo(...q);bg.stroke();
    }
    bg.restore();
  }
  drawBackdrop();
  function port(i, target, activeShots) {
    const a=angle(i), [x,y]=point(portR,a), act=activeShots.find(s=>s.lane===i), boss=wave===2&&phase!=='ready';
    ctx.save();ctx.translate(x,y);ctx.rotate(a+Math.PI/2);
    const glowing=Boolean(act), first=target?.lane===i;
    const accent=glowing?(boss?colors.gold:colors.coral):boss?'#ac8556':'#7397a4';
    if(glowing){
      const pulse=(Math.sin(age*10)*.5+.5)*.18+.19;
      ctx.globalAlpha=pulse;circle(0,0,boss?26:20,accent);ctx.globalAlpha=1;
    }
    if(boss){
      poly([[-24,-7],[-14,-22],[0,-13],[14,-22],[24,-7],[16,10],[0,19],[-16,10]],'#2b2427',accent,1.8);
      poly([[-17,-6],[-11,-12],[0,-4],[11,-12],[17,-6],[10,6],[0,11],[-10,6]],'#593e32');
      poly([[-10,0],[0,-5],[10,0],[0,6]],glowing?colors.gold:'#c77d56');
      circle(0,0,2.5,'#281719');
    } else {
      poly([[-16,-8],[-8,-16],[8,-16],[16,-8],[11,8],[0,16],[-11,8]],'#142735',accent,1.6);
      poly([[-8,-3],[0,-9],[8,-3],[0,7]],glowing?colors.coral:'#527380');
      line(-6,5,0,10,'#42606c',1);line(0,10,6,5,'#42606c',1);
    }
    if(first){
      ctx.strokeStyle=accent;ctx.lineWidth=2;
      for(const side of [-1,1]){
        ctx.beginPath();ctx.moveTo(side*26,-6);ctx.lineTo(side*26,6);ctx.lineTo(side*21,10);ctx.stroke();
      }
    }
    ctx.restore();
    const [dx,dy]=point(314,a);
    label(directions[i],dx,dy,first?accent:'#6a8994',11);
  }
  function drawBolt(s){
    const a=angle(s.lane);
    const t=clamp((clock-s.launch)/(s.hit-s.launch),0,1);
    const ink=s.wave===2?colors.gold:colors.coral;
    const isNext=shots.find(o=>!o.done&&clock>=o.tell)===s;
    ctx.save();ctx.rotate(a);
    if(clock<s.launch){
      const k=clamp((clock-s.tell)/(s.launch-s.tell),0,1);
      ctx.globalAlpha=.14+.19*k;line(guardR+6,0,portR-15,0,ink,2);ctx.globalAlpha=1;
      for(let j=0;j<3;j++){
        const u=portR-30-j*15-k*6;
        ctx.globalAlpha=.3+k*.55;line(u+4,-4,u,0,ink,1.8);line(u,0,u+4,4,ink,1.8);
      }
    }else{
      const r=portR+(guardR-portR)*t;
      ctx.globalAlpha=isNext ? .29 : .15;
      line(guardR+3,0,r-7,0,ink,1.8);ctx.globalAlpha=1;
      const trail=Math.min(portR-r+4,35);
      const gradient=ctx.createLinearGradient(r,0,r+trail,0);
      gradient.addColorStop(0,s.wave===2?'#d3934b':'#ce694f');gradient.addColorStop(1,'rgba(255,125,91,0)');
      poly([[r,-4],[r+trail,0],[r,4]],gradient);
      if(s.wave===2){
        poly([[r-13,0],[r-2,-7],[r+7,-5],[r+2,0],[r+7,5],[r-2,7]],ink);
        line(r-4,0,r+1,0,'#fff7ce',2);
      } else {
        poly([[r-12,0],[r+6,-6],[r+2,0],[r+6,6]],ink);
        line(r-5,0,r,0,'#ffe0c9',2);
      }
    }
    ctx.restore();
  }
  function sealGlyph(index, radius, earned){
    const glow=[colors.mint,'#93caff',colors.gold][index];
    const tint=earned?glow:'#627785';
    poly(hex(radius),earned?'#182e32':'#101d2a',tint,1.6);
    ctx.strokeStyle=tint;ctx.lineWidth=Math.max(1.2,radius*.12);ctx.lineJoin='round';ctx.lineCap='round';
    ctx.beginPath();
    const r=radius*.51;
    if(index===0){ctx.moveTo(-r,r*.5);ctx.lineTo(0,-r);ctx.lineTo(r,r*.5);ctx.closePath();}
    else if(index===1){ctx.moveTo(-r,0);ctx.lineTo(0,-r);ctx.lineTo(r,0);ctx.lineTo(0,r);ctx.closePath();}
    else{ctx.moveTo(-r,-r*.4);ctx.lineTo(-r*.65,r*.7);ctx.lineTo(r*.65,r*.7);ctx.lineTo(r,-r*.4);ctx.lineTo(r*.3,0);ctx.lineTo(0,-r*.85);ctx.lineTo(-r*.3,0);ctx.closePath();}
    ctx.stroke();
  }
  function drawSeals(){
    ctx.save();ctx.translate(-292,-292);
    label('SEALS',0,-9,'#a9c4cf',11,'left');
    for(let i=0;i<3;i++){
      ctx.save();ctx.translate(i*25+8,12);
      sealGlyph(i,10,i<seals);ctx.restore();
    }
    ctx.restore();
    if(seals===0 || phase!=='playing')return;
    const elapsed=clock-sealAt, final=endingAt!==null;
    if(elapsed<0 || elapsed>(final?1.55:1.07))return;
    ctx.save();
    if(final){
      const t=Math.min(1,elapsed/1.3);
      const radius=32+61*Math.sin(t*Math.PI/2);
      const tint=ctx.createRadialGradient(0,0,0,0,0,radius);
      tint.addColorStop(0,'rgba(251,234,176,'+(.1+t*.5)+')');tint.addColorStop(1,'rgba(255,195,96,0)');
      circle(0,0,radius,tint);
      for(let i=0;i<3;i++){
        ctx.save();
        const a=(i*TAU/3)-Math.PI/2+(reducedQuery.matches?0:t*.5),xy=point(radius*.8,a);
        ctx.translate(...xy);sealGlyph(i,11+t*3,true);ctx.restore();
      }
      ctx.globalAlpha=Math.min(1,elapsed*3);
      label('RIFT OPEN',0,-117,colors.gold,18,'center','bold');
    } else {
      const t=clamp(elapsed/1.07,0,1);
      ctx.globalAlpha=Math.min(1,(1-t)*4,t*7);
      ctx.translate(0,-101+(reducedQuery.matches?0:8*(1-t)));
      sealGlyph(seals-1,17,true);label('SEAL CLAIMED',0,-29,colors.mintLight,12);
    }
    ctx.restore();
  }
  function drawHero(){
    const a=angle(visualLane), active=phase!=='ready';
    const breathe=reducedQuery.matches?0:Math.sin(age*2.6);
    // Orientation marker remains at the actual interception lane during the shield animation.
    const aa=angle(lane);
    ctx.save();ctx.rotate(aa);
    const laneGlow=ctx.createLinearGradient(54,0,238,0);
    laneGlow.addColorStop(0,'rgba(96,252,211,.155)');laneGlow.addColorStop(1,'rgba(96,252,211,0)');
    poly([[48,-17],[235,-10],[244,0],[235,10],[48,17]],laneGlow);
    ctx.restore();
    ring(0,0,51,'#354d58',1);
    for(let i=0;i<6;i++){
      const u=angle(i);
      ring(0,0,56,i===lane?'#baffef':'#46626b',i===lane?3:1.5,u-.18,u+.18);
    }
    ctx.save();ctx.rotate(a);
    if(shiftFlash>0 && !reducedQuery.matches){
      ctx.globalAlpha=shiftFlash/.36*.55;line(-90,0,89,0,colors.mint,3);ctx.globalAlpha=1;
    }
    ctx.lineCap='round';
    ring(0,0,guardR+2,'#204d49',14,-.334,.334);
    ring(0,0,guardR+2,colors.mint,7,-.334,.334);
    ring(0,0,guardR+4,colors.mintLight,2,-.19,.19);
    for(const q of [-.34,.34]){
      const [x,y]=point(guardR+2,q);circle(x,y,3.6,'#f2fff7');
    }
    ctx.restore();
    // Tiny original helmet: asymmetric ribbon, segmented brass cheek plates, and luminous visor.
    ctx.save();ctx.translate(0,breathe*1.5);
    ctx.shadowColor='rgba(0,0,0,.42)';ctx.shadowBlur=8;ctx.shadowOffsetY=4;
    poly([[-22,10],[-37,18],[-34,23],[-45,30],[-29,29],[-16,18]],'#e17755');
    ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    poly([[-23,-13],[0,-28],[23,-13],[23,13],[0,27],[-23,13]],'#172c33','#a4cabe',2);
    poly([[-20,-13],[0,-24],[17,-14],[10,-10],[-11,-4],[-18,-5]],'#5e7e78');
    poly([[0,-24],[17,-14],[10,-10],[3,-14]],'#b4c7a7');
    poly([[-18,6],[-10,11],[0,20],[12,6],[19,5],[17,13],[0,24],[-17,13]],'#54716b');
    poly([[-18,-3],[-3,-8],[17,-4],[13,3],[-3,6],[-17,3]],'#071d24');
    poly([[-15,-1],[-3,-5],[13,-3],[10,0],[-3,2],[-15,1]],hurt>0?colors.coral:colors.mint);
    if(active && impact>0){
      ctx.globalAlpha=impact/.26*.5;poly(hex(29),'#cefff1');ctx.globalAlpha=1;
    }
    ctx.restore();
  }
  function paint(){
    ctx.setTransform(paintRatio,0,0,paintRatio,0,0);ctx.drawImage(scenic,0,0,size,size);
    ctx.save();ctx.translate(center,center);
    if(hurt>.18 && !reducedQuery.matches && phase==='playing'){
      const j=(hurt-.18)*7;ctx.translate(Math.sin(age*97)*j,Math.cos(age*73)*j);
    }
    const active=(phase==='ready'?[]:shots.filter(s=>!s.done&&s.wave===wave&&clock>=s.tell));
    for(let i=0;i<6;i++)port(i,active[0],active);
    for(const s of active)drawBolt(s);
    for(const p of reflections){
      const a=angle(p.lane), t=1-p.life/p.max, r=guardR+(portR-guardR)*t;
      ctx.save();ctx.rotate(a);line(r-16,0,r,0,colors.mint,2.5);
      poly([[r+8,0],[r,-5],[r-7,0],[r,5]],colors.mintLight);ctx.restore();
    }
    if(phase==='ready'){
      const t=reducedQuery.matches ? .47 : (age*.21)%1;
      ctx.save();ctx.rotate(angle(0));ctx.globalAlpha=.55;
      const r=portR+(guardR-portR)*t;
      poly([[r-10,0],[r+4,-5],[r+1,0],[r+4,5]],colors.coral);ctx.restore();
    }
    for(const p of ripples){
      const t=1-p.life/p.max;ctx.globalAlpha=(1-t)*.83;
      ring(p.x,p.y,p.from+(p.to-p.from)*t,p.color,1+(1-t)*2.5);
    }
    ctx.globalAlpha=1;drawHero();drawSeals();
    for(const p of sparks){ctx.globalAlpha=p.life/p.max;circle(p.x,p.y,p.r,p.color);}
    ctx.globalAlpha=1;
    for(const p of scrawls){
      ctx.globalAlpha=Math.min(1,p.life*4);
      label(p.label,p.x,p.y-11*(1-p.life/p.max),p.color,13,'center','bold');
    }
    ctx.globalAlpha=1;
    if(phase==='playing' && clock-announceAt<1.35){
      const fade=clamp((1.35-clock+announceAt)*4,0,1);
      ctx.globalAlpha=fade;
      label('0'+(wave+1)+'  /  '+translate(encounters[wave].name).toUpperCase(),0,119,wave===2?colors.gold:colors.mint,17,'center','bold');
      ctx.globalAlpha=1;
    }
    if(phase!=='ready' && wave===2){
      const w=9,gap=4,left=-(10*w+9*gap)/2;
      for(let i=0;i<10;i++){ctx.fillStyle=i<crownHits?colors.mint:'#604c3f';ctx.fillRect(left+i*(w+gap),190,w,4);}
      label(translate('CROWN')+'  '+Math.min(10,crownHits)+'/10',0,208,colors.gold,11);
    }
    ctx.restore();
  }
  function resize(){
    const box=canvas.getBoundingClientRect();
    const cssPx=Math.max(1, Math.min(box.width||size,box.height||size));
    const px=Math.max(1,Math.round(cssPx*Math.min(2,window.devicePixelRatio||1)));
    if(canvas.width!==px||canvas.height!==px){canvas.width=px;canvas.height=px;}
    paintRatio=px/size;paint();
  }
  if(window.ResizeObserver)new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize',resize);
  function frame(timestamp){
    const dt=frameAt===null?0:Math.min(.06,Math.max(0,(timestamp-frameAt)/1000));
    frameAt=timestamp;
    evolve(dt);paint();window.requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden && phase==='playing')pause();});
  window.addEventListener('blur',()=>{if(phase==='playing')pause();});
  window.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||e.defaultPrevented)return;
    const tag=e.target?.tagName;
    if(['INPUT','TEXTAREA','SELECT'].includes(tag))return;
    const key=e.key.toLowerCase();
    if(key==='enter' && e.target===canvas){
      e.preventDefault();
      if(e.repeat)return;
      if(phase==='paused')pause();else if(phase!=='playing')start();
      return;
    }
    if((key==='p'||key==='escape') && (phase==='playing'||phase==='paused')){
      e.preventDefault();if(!e.repeat)pause();return;
    }
    if(key==='m'){
      e.preventDefault();if(!e.repeat)mute();return;
    }
    if(phase!=='playing')return;
    if(key==='arrowleft'||key==='a'||key==='arrowright'||key==='d'||key==='shift'||key===' '){
      if(key===' '&& tag==='BUTTON')return;
      e.preventDefault();if(e.repeat)return;
      if(key==='shift'||key===' ')shift();else turn((key==='arrowleft'||key==='a')?-1:1);
    }
  });
  canvas.addEventListener('pointerdown',e=>{
    if(phase!=='playing'||e.button!==0)return;
    e.preventDefault();
    try{canvas.focus({preventScroll:true});}catch{canvas.focus();}
    const box=canvas.getBoundingClientRect(), x=(e.clientX-box.left)/box.width;
    if(x<.36)turn(-1);else if(x>.64)turn(1);else shift();
  });
  window.HexShift=Object.freeze({start,retry:start,turn,shift,pause,mute,snapshot:stats});
  resize();emit();window.requestAnimationFrame(frame);
})();
