// Local game fixture. The real rig, gameplay, geometry and physics run with a simulated display, DOM and clock.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';

const root = new URL('../', import.meta.url);
const threeURL = new URL('vendor/three.module.js', root);
const loaderURL = new URL('vendor/addons/GLTFLoader.js', root);
let drawnScene, drawnCamera, startup, inFlightRig;
globalThis.TestRenderer = class {
  constructor() { if (startup === 'webgl') throw Error('Error creating WebGL context.'); }
  async compileAsync() {
    if (startup === 'lost-compiling') {
      element('view').dispatchEvent(new Event('webglcontextlost', {cancelable:true}));
      throw Error('Graphics context lost during shader compilation');
    }
  }
  shadowMap = {};
  capabilities = { isWebGL2: false };
  info = { render: { calls: 0 } };
  renderTarget = null;
  getRenderTarget() { return this.renderTarget; }
  setRenderTarget(target) { this.renderTarget = target; }
  setPixelRatio() {}
  setSize() {}
  render(scene, camera) { this.info.render.calls++; drawnScene = scene; drawnCamera = camera; }
};
const moduleText = 'export * from ' + JSON.stringify(threeURL.href) + ';export const WebGLRenderer = globalThis.TestRenderer;';
const shim = 'data:text/javascript;base64,' + Buffer.from(moduleText).toString('base64');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three') return { url: shim, shortCircuit: true };
    if (specifier === 'three/addons/loaders/GLTFLoader.js') return { url: loaderURL.href, shortCircuit: true };
    return next(specifier, context);
  }
});
const paint = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
  get: (obj, prop) => obj[prop] ?? (() => {})
});
class Element extends EventTarget {
  dataset = {}; style = {}; children = []; open = false; hidden = false;
  pointers = new Set(); offsetParent = {};
  clientWidth = 1280; clientHeight = 720; textContent = '';
  getContext() { return paint; }
  append(...children) { this.children.push(...children); }
  focus() { document.activeElement=this; }
  click() { this.dispatchEvent(new Event('click')); }
  setAttribute() {}
  setPointerCapture(id) { this.pointers.add(id); }
  releasePointerCapture(id) { this.pointers.delete(id); }
  hasPointerCapture(id) { return this.pointers.has(id); }
  getBoundingClientRect() { return {left:0,top:0,width:100,height:100,right:100,bottom:100}; }
  showModal() { this.open=true; }
  close() { this.open=false; this.dispatchEvent(new Event('close')); }
  querySelector() { return this.children[0] ||= new Element(); }
}
const html = await readFile(new URL('index.html', root), 'utf8');
const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
for (const id of ['qa-status','qa-result','qa-repeat']) elements.set(id,new Element());
const infoButtons=Array.from(html.matchAll(/data-open="([^"]+)"/g),match=>{
  const b=new Element();b.dataset.open=match[1];return b;
});
const element = id => { assert.ok(elements.has(id), 'DOM element missing: ' + id); return elements.get(id); };
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: new Element(), body: new Element(), createElement: () => new Element(), getElementById: element,
  querySelector: selector => selector === 'dialog[open]' ? (element('info-dialog').open?element('info-dialog'):null) : element(selector.slice(1)),
  querySelectorAll: selector => selector==='[data-open]'?infoButtons:[]
});
globalThis.window = Object.assign(new EventTarget(), { setTimeout: () => 0, clearTimeout() {} });
globalThis.self = globalThis;
globalThis.location = { search: '?qa' };
globalThis.createImageBitmap = async () => ({ width: 256, height: 256 });
let now = 100, nextFrame;
Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } });
globalThis.requestAnimationFrame = callback => { nextFrame = callback; };
const T = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
GLTFLoader.prototype.loadAsync = async function (url) {
  const source = startup === 'missing-rig' ? new URL('character/missing-test.glb',root) : new URL(url);
  const bytes = await readFile(source);
  inFlightRig = this.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  if (startup === 'lost-loading') element('view').dispatchEvent(new Event('webglcontextlost', {cancelable:true}));
  return inFlightRig;
};
T.TextureLoader.prototype.load = function (url, onLoad) {
  const texture = new T.Texture();
  onLoad?.(texture);
  return texture;
};
async function bootLocalGame(fault = '') {
  startup = fault;
  await import(new URL('game.mjs', root));
  for (let i=0; i<500; i++) {
    if (window.apartmentQA || element('load-error').textContent) break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  if (inFlightRig) await inFlightRig;
  await new Promise(setImmediate);
  if (!fault) assert.ok(window.apartmentQA, element('load-error').textContent || 'Game did not boot');
}
const snap = () => window.apartmentQA.snapshot();
const player = () => snap().player;
const ui = name => element(name).textContent;
const event = (target, name, fields) => target.dispatchEvent(Object.assign(new Event(name, { cancelable: true }), fields));
const keys = new Set();
function press(key, held) {
  if (keys.has(key) === held) return;
  event(window, held ? 'keydown' : 'keyup', { key: key === 'Escape' ? key : key.replace('Key',''), code: key, repeat: false });
  held ? keys.add(key) : keys.delete(key);
}
function tap(key) { press(key, true); press(key, false); }
function ticks(frames, hz = 60) {
  for (let i = 0; i < frames; i++) { now += 1000 / hz; nextFrame?.(now); }
}

export { T, bootLocalGame, drawnScene, drawnCamera, element, infoButtons, snap, player, ui, event, press, tap, ticks };
