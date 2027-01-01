import { useEffect, useRef, useState } from 'react';
import { invoke, thumbUrl } from '../api';

// Skulpturens video har farven oeverst og masken nederst i samme billede.
// WebGL saetter dem sammen til en gennemsigtig skulptur, paa samme maade
// som sitet (SkulpturVideo.astro), og man kan dreje den med musen.

// 1, naar forsiden bevaeger sig mod hoejre, mens videoen koerer; ellers -1.
const RETNING = -1;
const PUNKT = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
// Farven er allerede ganget med masken. Graenserne fjerner stoej fra
// komprimeringen i det helt tomme og det helt fyldte.
const FARVE = 'precision mediump float;varying vec2 v;uniform sampler2D t;void main(){float a=clamp((texture2D(t,vec2(v.x,v.y*.5+.5)).r-.03)/.94,0.,1.);gl_FragColor=vec4(min(texture2D(t,vec2(v.x,v.y*.5)).rgb,vec3(a)),a);}';

// En funktion der tegner videoens aktuelle billede, eller null uden WebGL.
function tegner(canvas, video) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, kode] of [[gl.VERTEX_SHADER, PUNKT], [gl.FRAGMENT_SHADER, FARVE]]) {
    const del = gl.createShader(type);
    gl.shaderSource(del, kode);
    gl.compileShader(del);
    gl.attachShader(program, del);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [navn, vaerdi] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, navn, vaerdi);
  return () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

// Forhaandsvisningen i Product og Shop: billedet, og for en skulptur med en
// video den drejende skulptur.
export default function ProduktVisning({ row, dataRev }) {
  const [work, setWork] = useState(null);
  useEffect(() => {
    let live = true;
    invoke('work:get', { imageId: row.image_id }).then((w) => { if (live) setWork(w); }).catch(() => {});
    return () => { live = false; };
  }, [row, dataRev]);
  const w = work?.imageId === row.image_id ? work : null;
  const skulptur = w?.category === 'Sculptures';
  return (
    <>
      <div className={`stor-preview lille-preview ${skulptur ? 'skulptur-flade' : ''}`}>
        {skulptur && w.video
          ? <Drejende key={`${row.image_id}|${w.video}`} row={row} video={w.video} navn={w.effective.title} />
          : <img src={thumbUrl(row.file_id, row.mtime, 512, row.rotation)} alt="" />}
      </div>
      {skulptur && !w.video && <p className="vaerk-note">No video yet. Choose it under Video.</p>}
    </>
  );
}

function Drejende({ row, video, navn }) {
  const fladeRef = useRef(null);
  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const [vises, setVises] = useState(false);
  const [note, setNote] = useState(null);
  const [stoppet, setStoppet] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const stoppetRef = useRef(stoppet);
  stoppetRef.current = stoppet;

  useEffect(() => {
    const v = videoRef.current;
    const canvas = canvasRef.current;
    const flade = fladeRef.current;
    let tegn = null;
    let live = true;
    let holder = false;
    let maal = null;
    let startX = 0;
    let startTid = 0;
    let naeste = 0;

    const tegnNu = () => { if (tegn && v.readyState >= 2) { tegn(); setVises(true); } };
    const loekke = () => {
      if (!live) return;
      if (!v.paused) tegnNu();
      naeste = v.requestVideoFrameCallback(loekke);
    };
    // Der springes kun til det nyeste oenske, naar det forrige er faerdigt.
    const spring = () => {
      if (maal === null || v.seeking || !v.duration) return;
      const tid = maal;
      maal = null;
      v.currentTime = tid;
    };
    const drejTil = (tid) => {
      const d = v.duration;
      if (!d) return;
      maal = Math.min(((tid % d) + d) % d, d - 0.05);
      spring();
    };
    const klar = () => {
      // Farve og maske staar over hinanden, saa videoen er hoejere end bred
      // efter halvering. En almindelig video vises ikke forkert, men meldes.
      const billede = flade.querySelector('img');
      const forhold = v.videoWidth / (v.videoHeight / 2);
      const skal = billede.naturalWidth / billede.naturalHeight;
      if (Number.isFinite(skal) && Math.abs(forhold / skal - 1) > 0.05) {
        setNote('This video is not a cut-out made for the site (colour above, mask below), or it belongs to another picture.');
        return;
      }
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight / 2;
      tegn = tegner(canvas, v);
      if (!tegn) return;
      tegnNu();
      naeste = v.requestVideoFrameCallback(loekke);
      if (!stoppetRef.current) v.play().catch(() => setStoppet(true));
    };
    // Billedets maal bruges i tjekket, saa begge skal vaere hentet.
    const naarKlar = () => {
      const billede = flade.querySelector('img');
      if (billede.complete) klar();
      else billede.addEventListener('load', () => { if (live) klar(); }, { once: true });
    };
    const efterSpring = () => { if (v.paused) tegnNu(); spring(); };
    const fejl = () => { setVises(false); setNote('The video could not be read. Is the file still there?'); };
    const ned = (e) => {
      if (e.button !== 0 || holder || !tegn) return;
      e.preventDefault();
      holder = true;
      v.pause();
      startX = e.clientX;
      startTid = maal ?? v.currentTime;
      flade.setPointerCapture(e.pointerId);
      flade.classList.add('holder');
    };
    const flyt = (e) => {
      // Skulpturens bredde er en halv omgang, saa forsiden foelger haanden.
      if (holder) drejTil(startTid + (RETNING * (e.clientX - startX) * v.duration) / (2 * canvas.clientWidth));
    };
    const slip = () => {
      if (!holder) return;
      holder = false;
      flade.classList.remove('holder');
      if (!stoppetRef.current) v.play().catch(() => {});
    };
    v.addEventListener('loadeddata', naarKlar, { once: true });
    v.addEventListener('seeked', efterSpring);
    v.addEventListener('error', fejl);
    flade.addEventListener('pointerdown', ned);
    flade.addEventListener('pointermove', flyt);
    flade.addEventListener('pointerup', slip);
    flade.addEventListener('pointercancel', slip);
    v.src = `thumb://video/${row.image_id}?v=${encodeURIComponent(video)}`;
    return () => {
      live = false;
      v.cancelVideoFrameCallback?.(naeste);
      v.removeEventListener('loadeddata', naarKlar);
      v.removeEventListener('seeked', efterSpring);
      v.removeEventListener('error', fejl);
      flade.removeEventListener('pointerdown', ned);
      flade.removeEventListener('pointermove', flyt);
      flade.removeEventListener('pointerup', slip);
      flade.removeEventListener('pointercancel', slip);
      v.pause();
      v.removeAttribute('src');
      v.load();
      canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const skift = () => {
    const ny = !stoppet;
    setStoppet(ny);
    if (ny) videoRef.current.pause();
    else videoRef.current.play().catch(() => setStoppet(true));
  };
  return (
    <div className="skulptur-felt">
      <div ref={fladeRef} className={`skulptur-drej ${vises ? 'vises' : ''}`} title={vises ? 'Drag to turn' : undefined}>
        <img src={thumbUrl(row.file_id, row.mtime, 512, row.rotation)} alt="" draggable={false} />
        <canvas ref={canvasRef} aria-hidden="true" />
        <video ref={videoRef} crossOrigin="anonymous" muted loop playsInline preload="auto" tabIndex={-1} aria-hidden="true" />
      </div>
      {vises && (
        <button className="lille skulptur-knap" onClick={skift} aria-label={`${stoppet ? 'Play' : 'Pause'} ${navn}`}>
          {stoppet ? 'Play' : 'Pause'}
        </button>
      )}
      {note && <p className="skulptur-note">{note}</p>}
    </div>
  );
}
