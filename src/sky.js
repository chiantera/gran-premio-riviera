import * as THREE from 'three';

export const SUN = new THREE.Vector3(-0.62, 0.42, 0.66).normalize();
const v3 = (c) => { const k = new THREE.Color(c); return `vec3(${k.r.toFixed(4)},${k.g.toFixed(4)},${k.b.toFixed(4)})`; };

/** Colore dell'orizzonte: caldo verso il sole, azzurro altrove. Lo usano cielo, foschia e mare, così si fondono. */
const HAZE = `
  const vec3 SUN_DIR = vec3(${SUN.x.toFixed(5)},${SUN.y.toFixed(5)},${SUN.z.toFixed(5)});
  vec3 hazeColor(vec3 d){ float w = max(dot(normalize(d.xz + 1e-5), normalize(SUN_DIR.xz)), 0.); return mix(${v3('#b9d3df')}, ${v3('#ffdcab')}, w * w * .85); }`;
const GRADIENT = `
  vec3 skyGradient(vec3 r){ float y = max(r.y, 0.); vec3 c = mix(hazeColor(r), ${v3('#7dbbd8')}, smoothstep(0., .2, y)); return mix(c, ${v3('#2468a8')}, smoothstep(.12, .75, y)); }`;

// La foschia di Three.js ha un colore solo: qui dipende dalla direzione dello sguardo
const C = THREE.ShaderChunk;
C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogDir;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\n vFogDir = ( vec4( mvPosition.xyz, 0. ) * viewMatrix ).xyz;\n#endif';
C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogDir; uniform float fogNear; uniform float fogFar;\n${HAZE}\n#endif`;
C.fog_fragment = `#ifdef USE_FOG
  float fogD = length( vFogDir ); float fogFactor = 1. - exp( - pow( fogD / fogFar, 1.5 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor( vFogDir ), fogFactor );
#endif`;
// La foschia va mescolata prima del tone mapping, come il cielo
for (const k of ['meshstandard', 'meshphysical', 'meshlambert', 'meshbasic']) {
  const s = THREE.ShaderLib[k === 'meshstandard' ? 'standard' : k === 'meshphysical' ? 'physical' : k === 'meshlambert' ? 'lambert' : 'basic'];
  s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', '#include <fog_fragment>\n#include <tonemapping_fragment>');
}

/** Il cielo, con nuvole e monti lontani, si calcola una volta sola e diventa sfondo e riflessi. */
export function buildSky(scene, renderer) {
  scene.fog = new THREE.Fog('#d9dcd2', 0, 2100);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; ${HAZE} ${GRADIENT}
      float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<7;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.;a*=.5;}return s;}
      float cumulus(vec2 p){return fb(p*.85+vec2(fb(p*.6+3.)*.9,4.));}
      void main(){ vec3 r=normalize(d), c=skyGradient(r);
        float s=max(dot(r,SUN_DIR),0.);
        c+=vec3(1.,.78,.48)*(pow(s,6.)*.12+pow(s,48.)*.28+pow(s,1400.)*14.);
        if(r.y>.015){
          vec2 q=r.xz/(r.y+.1);
          float ci=smoothstep(.5,.95,fb(q*vec2(.35,1.5)+20.))*smoothstep(.06,.3,r.y); c=mix(c,vec3(1.,.97,.93)*1.05,ci*.35);
          vec2 p=q*.8; float n=cumulus(p), den=smoothstep(.53,.66,n)*smoothstep(.015,.09,r.y);
          float shade=clamp((cumulus(p+normalize(SUN_DIR.xz)*.16)-n)*4.5+.42,0.,1.);
          vec3 lit=mix(vec3(1.25,1.16,1.02),vec3(.50,.59,.70),shade)+vec3(1.,.7,.4)*pow(s,10.)*.5;
          c=mix(c,mix(hazeColor(r),lit,smoothstep(.01,.2,r.y)),den*.92);
        }
        float a=atan(r.x,-r.z), inland=smoothstep(2.25,1.35,abs(a));
        for(int i=0;i<3;i++){ float f=float(i), e=(.105-f*.03)*inland*(.35+fb(vec2(a*(2.4+f*1.7)+f*9.,f*3.))*1.15)-.004;
          vec3 m=mix(${v3('#5d7f9e')},${v3('#5f8272')},f*.5); m=mix(m,hazeColor(r),.62-f*.13+.25*smoothstep(e,0.,r.y));
          c=mix(c,m,smoothstep(.0012,-.0012,r.y-e)*step(.001,inland)); }
        c=mix(c,${v3('#7d7a66')}*.5,smoothstep(-.01,-.25,r.y));
        gl_FragColor=vec4(c,1.); }`,
  }));
  const bake = new THREE.Scene(); bake.add(dome);
  const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: false });
  new THREE.CubeCamera(1, 200, rt).update(renderer, bake);
  scene.background = rt.texture;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromCubemap(rt.texture).texture; scene.environmentIntensity = 0.8;
  pm.dispose(); dome.geometry.dispose(); dome.material.dispose();
}

/** Mare: onde a tre scale, riflesso del cielo, luccichio del sole, fondali chiari e schiuma a riva. */
export function buildSea(scene, waves, height, size, level) {
  const u = { t: { value: 0 }, waves: { value: waves }, height: { value: height } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: 'varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: `varying vec3 w; uniform float t; uniform sampler2D waves,height; ${HAZE} ${GRADIENT}
      vec2 wv(vec2 p){ return texture2D(waves,p).xy-.5; }
      void main(){ vec3 V=w-cameraPosition; float D=length(V); V/=D;
        vec2 a=mat2(.8,.6,-.6,.8)*w.xz, b=mat2(.31,-.95,.95,.31)*w.xz;
        vec2 far=wv(a/310.+vec2(t*.002,-t*.003))+wv(b/137.+vec2(t*.004,t*.002));
        vec2 g=(wv(a/19.+vec2(t*.023,t*.013))+wv(b/53.+vec2(-t*.008,t*.011))*.9)/(1.+D/260.)+far*.35/(1.+D/900.);
        vec3 N=normalize(vec3(g.x*.5,1.,g.y*.5));
        vec3 R=reflect(V,N); R.y=abs(R.y)+.02;
        float F=.03+.97*pow(1.-max(dot(-V,N),0.),5.);
        vec2 q=w.xz/${size.toFixed(1)}+.5; float land=all(lessThan(abs(q-.5),vec2(.499)))?texture2D(height,q).r:-20.;
        float depth=max(${level.toFixed(2)}-land,0.);
        vec3 body=mix(${v3('#5fd0c4')},${v3('#0b5f86')},1.-exp(-depth*.16)); body*=.6+(far.x+far.y)*.22+g.x*.25;
        vec3 c=mix(body,skyGradient(normalize(R)),min(F,.75));
        c+=vec3(1.,.82,.55)*pow(max(dot(normalize(R),SUN_DIR),0.),220.)*5.;
        float surf=sin(depth*2.6-t*.9+g.x*9.)*.5+.5; c=mix(c,vec3(.95,.97,.94),smoothstep(1.5,.1,depth)*(.35+.65*surf)*step(-19.,land));
        c=mix(c,hazeColor(V),1.-exp(-pow(D/2600.,1.5)));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.position.y = level; scene.add(m);
  return (time) => { u.t.value = time; };
}
