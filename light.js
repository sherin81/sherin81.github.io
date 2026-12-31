// Materials, light and grading. Everything here is computed inside the material shaders, not in
// screen-space passes, so a VR headset sees the same picture as a monitor at a steady frame rate.
import * as THREE from 'three';

/* ---------- colour grading: a filmic curve with cool shadows and warm highlights ---------- */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  /vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/, `
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  color = clamp( ( color * ( 2.51 * color + 0.03 ) ) / ( color * ( 2.43 * color + 0.59 ) + 0.14 ), 0.0, 1.0 );
  float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
  color = mix( vec3( l ), color, 1.1 );
  color *= mix( vec3( 0.93, 0.99, 1.07 ), vec3( 1.035, 1.0, 0.95 ), smoothstep( 0.02, 0.6, l ) );
  return clamp( color, 0.0, 1.0 );
}`);

/* ---------- sun through the skylights, and ambient occlusion ---------- */
export const SUN = new THREE.Vector3(-0.34, 1, 0.13).normalize();   // direction towards the sun
const glsl = (v) => v.toFixed(4);

export const shared = { uSun: { value: new THREE.Color('#ffdfae').multiplyScalar(14) }, uRooms: { value: [] } };

// rooms: [{ near, end, bars }]; call once the building is laid out, before the first render.
export function describeRooms(rooms) {
  shared.uRooms.value = rooms.map((r) => new THREE.Vector4(r.near, r.end, (r.near - r.end - 3) / r.bars, (r.near + r.end) / 2));
}
const skylight = (H) => `
// How much of a skylight the sun shines through at (x, z) on the ceiling. blur = shadow softness.
float skyMask( vec2 q, vec4 room, float blur ) {
  float zz = room.x - 1.5 - q.y, len = room.x - room.y - 3.0;
  float a = smoothstep( -blur, blur, 2.0 - abs( q.x ) ) * smoothstep( -blur, blur, zz ) * smoothstep( -blur, blur, len - zz );
  float bx = abs( fract( ( q.x + 2.0 ) / 1.3333 + 0.5 ) - 0.5 ) * 1.3333;
  float bz = abs( fract( zz / room.z + 0.5 ) - 0.5 ) * room.z;
  // Blinds leave a strip open in every other row of panes, so direct sun arrives in separate beams.
  float row = abs( fract( zz / room.z * 0.5 ) - 0.25 ) * 2.0 * room.z;
  a *= mix( 0.03, 1.0, smoothstep( -blur, blur, room.z * 0.3 - row ) );
  return a * smoothstep( 0.045 - blur, 0.045 + blur, bx ) * smoothstep( 0.045 - blur, 0.045 + blur, bz );
}
vec2 toCeiling( vec3 p ) { return p.xz + vec2( ${glsl(SUN.x / SUN.y)}, ${glsl(SUN.z / SUN.y)} ) * ( ${glsl(H)} - p.y ); }`;

// Adds sunlight (with glazing-bar and bench shadows) and room ambient occlusion to a PBR material.
export function lit(mat, { H, W, rooms, extra = '' }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 roomPos = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          roomPos = instanceMatrix * roomPos;
        #endif
        vRoomPos = ( modelMatrix * roomPos ).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vRoomPos;
        uniform vec3 uSun;
        uniform vec4 uRooms[ ${rooms} ];
        ${skylight(H)}
        float corner( float d, float facing ) { return 1.0 - ( 0.42 * exp( -d * 9.0 ) + 0.34 * exp( -d * 1.7 ) ) * ( 1.0 - facing * facing ); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 p = vRoomPos, n = abs( inverseTransformDirection( nonPerturbedNormal, viewMatrix ) );
          vec4 room = uRooms[ 0 ];
          for ( int i = 1; i < ${rooms}; i ++ ) if ( p.z < uRooms[ i - 1 ].y - 0.25 ) room = uRooms[ i ];

          float inDoor = step( abs( p.x ), 1.3 ) * step( p.y, 3.1 );
          float ao = corner( max( p.y, 0.0 ), n.y ) * corner( max( ${glsl(H)} - p.y, 0.0 ), n.y )
            * corner( max( ${glsl(W / 2)} - abs( p.x ), 0.0 ), n.x )
            * mix( corner( max( min( room.x - p.z, p.z - room.y ), 0.0 ), n.z ), 1.0, inDoor );
          vec2 b = abs( vec2( p.x, p.z - room.w ) ) - vec2( 0.3, 1.05 );
          float bench = length( max( b, 0.0 ) );
          if ( p.y < 0.02 ) ao *= 1.0 - 0.62 * exp( -bench * 5.0 );
          reflectedLight.indirectDiffuse *= ao;
          reflectedLight.indirectSpecular *= ao;
          reflectedLight.directDiffuse *= mix( 1.0, ao, 0.7 );

          float drop = ${glsl(H)} - p.y;
          float sun = skyMask( toCeiling( p ), room, 0.006 + drop * 0.005 );
          if ( p.y < 0.38 ) {
            vec2 t = abs( vec2( p.x, p.z - room.w ) + vec2( ${glsl(SUN.x / SUN.y)}, ${glsl(SUN.z / SUN.y)} ) * ( 0.45 - p.y ) ) - vec2( 0.3, 1.05 );
            sun *= smoothstep( -0.012, 0.012, max( t.x, t.y ) );
          }
          if ( sun > 0.001 ) {
            IncidentLight s;
            s.direction = normalize( ( viewMatrix * vec4( ${glsl(SUN.x)}, ${glsl(SUN.y)}, ${glsl(SUN.z)}, 0.0 ) ).xyz );
            s.color = uSun * sun;
            s.visible = true;
            RE_Direct( s, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          }
        }`)
      .replace('#include <opaque_fragment>', extra + '\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'lit' + rooms + extra;
  return mat;
}

/* ---------- volumetric light ---------- */
// Marches each view ray through the slanted block of sunlight under one skylight.
export function sunShafts({ H, W }, room, time) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    uniforms: { uRoom: { value: new THREE.Vector4(room.near, room.end, (room.near - room.end - 3) / room.bars, 0) }, uSteps: { value: 16 }, uTime: time },
    vertexShader: 'varying vec3 vP; void main() { vP = ( modelMatrix * vec4( position, 1.0 ) ).xyz; gl_Position = projectionMatrix * viewMatrix * vec4( vP, 1.0 ); }',
    fragmentShader: `
      varying vec3 vP; uniform vec4 uRoom; uniform int uSteps; uniform float uTime;
      ${skylight(H)}
      void main() {
        vec3 ro = cameraPosition, rd = normalize( vP - ro );
        // Slide the ray into skylight space, where the slanted shaft is an upright box.
        vec2 k = vec2( ${glsl(SUN.x / SUN.y)}, ${glsl(SUN.z / SUN.y)} );
        vec3 o = vec3( toCeiling( ro ), ro.y ).xzy, d = vec3( rd.x - k.x * rd.y, rd.y, rd.z - k.y * rd.y );
        vec3 lo = vec3( -2.0, 0.0, uRoom.y + 1.5 ), hi = vec3( 2.0, ${glsl(H - 0.14)}, uRoom.x - 1.5 );
        vec3 inv = 1.0 / ( d + vec3( 1e-5 ) ), a = ( lo - o ) * inv, b = ( hi - o ) * inv;
        vec3 mn = min( a, b ), mx = max( a, b );
        float t0 = max( max( mn.x, mn.y ), max( mn.z, 0.0 ) ), t1 = min( mx.x, min( mx.y, mx.z ) );
        if ( t1 <= t0 ) discard;
        float dt = ( t1 - t0 ) / float( uSteps );
        float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
        float sum = 0.0, wide = dt * abs( d.z ) * 0.45;   // steps longer than a beam blur it instead of missing it
        for ( int i = 0; i < 24; i ++ ) {
          if ( i >= uSteps ) break;
          vec3 q = o + d * ( t0 + ( float( i ) + jitter ) * dt );
          float dust = 0.72 + 0.28 * sin( q.x * 2.3 + uTime * 0.13 + 1.7 * sin( q.y * 1.9 - uTime * 0.1 ) ) * sin( q.z * 1.7 + q.y * 1.1 + uTime * 0.09 );
          sum += skyMask( q.xz, uRoom, 0.03 + ( ${glsl(H)} - q.y ) * 0.008 + wide ) * dust * mix( 0.45, 1.0, q.y / ${glsl(H)} );
        }
        float haze = 1.0 - exp( -sum * dt * 0.8 );
        float toward = pow( max( dot( rd, vec3( ${glsl(SUN.x)}, ${glsl(SUN.y)}, ${glsl(SUN.z)} ) ), 0.0 ), 4.0 );
        // Written as a display value and capped, so distant paintings are veiled but never washed out.
        gl_FragColor = vec4( vec3( 1.0, 0.9, 0.72 ) * min( haze * ( 0.55 + 0.3 * toward ), 0.3 ), 1.0 );
      }`,
  });
  const m = new THREE.Mesh(new THREE.BoxGeometry(W - 0.24, H - 0.02, room.near - room.end - 0.04), mat);
  m.position.set(0, H / 2, (room.near + room.end) / 2);
  m.renderOrder = 6; m.frustumCulled = false;
  return m;
}

// Soft beams from the picture lamps: one instanced draw for the whole building.
export function lampBeams(count, time) {
  const geo = new THREE.CylinderGeometry(0.05, 0.62, 1, 28, 1, true).translate(0, -0.5, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: time },
    vertexShader: `varying float vAlong; varying vec3 vN, vV, vW;
      void main() { vAlong = -position.y; mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4( position, 1.0 ); vW = w.xyz;
        vN = normalize( mat3( m ) * vec3( position.x, 0.0, position.z ) ); vV = cameraPosition - vW; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying float vAlong; varying vec3 vN, vV, vW; uniform float uTime;
      void main() {
        float edge = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 2.5 );
        float dust = 0.8 + 0.2 * sin( vW.x * 5.0 + vW.y * 4.0 + uTime * 0.2 ) * sin( vW.z * 5.0 - uTime * 0.17 );
        float a = edge * dust * pow( 1.0 - smoothstep( 0.0, 0.74, vAlong ), 1.6 ) * smoothstep( 0.4, 2.0, length( vV ) );
        gl_FragColor = vec4( vec3( 1.0, 0.86, 0.66 ) * a * 0.3, 1.0 );
      }`,
  });
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.renderOrder = 5; m.frustumCulled = false;
  return m;
}

// Dust drifting in the sunlight of the room the visitor is in.
export function dustMotes({ H }, time) {
  const n = 260, pos = new Float32Array(n * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uRoom: { value: new THREE.Vector4() }, uTime: time, uScale: { value: 1 } },
    vertexShader: `uniform vec4 uRoom; uniform float uTime, uScale; varying float vA; ${skylight(H)}
      void main() {
        vec3 r = position;
        r.y = fract( r.y - uTime * 0.004 * ( 0.4 + r.x ) );
        vec3 p = vec3( mix( -2.2, 4.0, r.x ), r.y * ${glsl(H)}, mix( uRoom.y + 1.0, uRoom.x - 1.0, r.z ) );
        p.x += 0.12 * sin( uTime * 0.21 + r.z * 40.0 ); p.z += 0.12 * sin( uTime * 0.17 + r.x * 40.0 );
        vec4 v = viewMatrix * vec4( p, 1.0 );
        vA = skyMask( toCeiling( p ), uRoom, 0.08 ) * smoothstep( 0.3, 1.2, -v.z ) * ( 1.0 - smoothstep( 7.0, 12.0, -v.z ) );
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp( uScale * ( 0.0035 + 0.004 * r.x ) / max( -v.z, 0.1 ), 1.0, 9.0 );
      }`,
    fragmentShader: `varying float vA; void main() { float d = length( gl_PointCoord - 0.5 ); gl_FragColor = vec4( vec3( 1.0, 0.9, 0.72 ) * vA * smoothstep( 0.5, 0.1, d ) * 0.4, 1.0 ); }`,
  });
  const m = new THREE.Points(geo, mat);
  m.renderOrder = 7; m.frustumCulled = false;
  return m;
}

/* ---------- surfaces ---------- */
// Turns a greyscale height drawing into a tileable normal map.
export function normalMap(height, strength) {
  const { width: w, height: h } = height, src = height.getContext('2d').getImageData(0, 0, w, h).data;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), out = g.createImageData(w, h), at = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = 1 / Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    out.data[i] = (dx * l * 0.5 + 0.5) * 255; out.data[i + 1] = (dy * l * 0.5 + 0.5) * 255; out.data[i + 2] = (l * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
export function draw(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d', { willReadFrequently: true }), w, h); return c;
}

// What polished surfaces reflect: a dim room lit by a long skylight and warm lamps.
export function roomReflections(renderer) {
  const s = new THREE.Scene(), glow = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  const add = (mat, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); s.add(m); };
  add(glow('#8d8579', 0.62), 11, 4.6, 16, 0, 0.7, 0);
  add(glow('#f3f6ff', 5), 4, 0.05, 12, 0, 2.95, 0);
  add(glow('#a8988a', 0.6), 11, 0.05, 16, 0, -1.55, 0);
  for (const x of [-3.4, 3.4]) for (let z = -6; z <= 6; z += 3) add(glow('#ffdcae', 14), 0.18, 0.1, 0.18, x, 2.6, z);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, 0.03).texture;
  p.dispose();
  return t;
}
