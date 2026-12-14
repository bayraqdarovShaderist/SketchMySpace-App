// .glb import: parse, normalise (footprint centred, floor at y=0) and cache.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

export function bufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

export function base64ToBuffer(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

// Returns { object (metres, normalised), native: {w,d,h} in cm assuming the file is in metres }
export function parseGLB(buffer) {
  return new Promise((resolve, reject) => {
    loader.parse(buffer, '', (gltf) => {
      const scene = gltf.scene || gltf.scenes[0];
      if (!scene) return reject(new Error('The file has no 3D scene.'));
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      if (box.isEmpty()) return reject(new Error('The model is empty.'));
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      const holder = new THREE.Group();
      scene.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
      holder.add(scene);
      resolve({ object: holder, native: { w: size.x * 100, d: size.z * 100, h: size.y * 100 } });
    }, (err) => reject(new Error('Could not read this .glb file: ' + (err && err.message ? err.message : err))));
  });
}

// Scale the normalised object so its bounding box equals `size` (cm).
// The object is in metres, `native` is its size in cm.
export function fitObject(parsed, size) {
  const g = new THREE.Group();
  const inner = parsed.object.clone(true);
  inner.scale.set(size.w / parsed.native.w, size.h / parsed.native.h, size.d / parsed.native.d);
  g.add(inner);
  return g;
}
