// node tools/bake/startup.mjs — rebuild sky reflections and the safe retry's decal sheet.
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import * as THREE from 'three';
    import { Sky, SUN_DIRECTION } from './src/render/Sky';
    import { createEngineUniforms } from './src/render/engine';
    import { TextureBaker } from './src/render/materials/TextureBaker';
    import { DECAL_PARTS } from './src/render/materials/decalAtlas.glsl';
    Object.assign(window, { THREE, Sky, SUN_DIRECTION, createEngineUniforms, TextureBaker, DECAL_PARTS });
  ` }, bundle: true, write: false, define: { 'import.meta.env': '{}' },
});
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('console', msg => console.log(msg.text()));
  await page.addScriptTag({ content: outputFiles[0].text });
  const presets = await page.evaluate(() => Object.keys(window.SUN_DIRECTION));
  for (const preset of presets) {
    const encoded = await page.evaluate(name => {
      const { THREE, Sky, SUN_DIRECTION, createEngineUniforms, TextureBaker } = window;
      const renderer = new THREE.WebGLRenderer();
      renderer.debug.onShaderError = () => { throw Error('Sky bake shader failure'); };
      const engine = createEngineUniforms();
      engine.opMoonDir.value.set(...SUN_DIRECTION[name]).normalize();
      engine.opNoise.value = new TextureBaker(renderer, 1).noiseTexture();
      const sky = new Sky(engine);
      sky.setAtmosphere(name);
      const scene = new THREE.Scene();
      scene.add(sky.mesh);
      const pmrem = new THREE.PMREMGenerator(renderer);
      const target = pmrem.fromScene(scene, 0, 0.1, 100, { size: 256 });
      const gl = renderer.getContext();
      if (target.texture.mipmaps.length !== 6) throw Error('Unexpected PMREM mip count');
      let binary = '';
      // Three flips X for file cubes relative to render targets. Exchange +/-X and mirror every face.
      for (const face of [1, 0, 2, 3, 4, 5]) {
        for (const [lod, {width: size}] of target.texture.mipmaps.entries()) {
          renderer.setRenderTarget(target, face, lod);
          const pixels = new Float32Array(size * size * 4);
          gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, pixels);
          if (gl.getError() || !pixels.every(Number.isFinite) || !pixels.some(x => x > 0)) throw Error('Invalid cube face');
          const half = new Uint16Array(pixels.length);
          for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            for (let c = 0; c < 4; c++) {
              half[(y * size + x) * 4 + c] = THREE.DataUtils.toHalfFloat(pixels[(y * size + size - 1 - x) * 4 + c]);
            }
          }
          const bytes = new Uint8Array(half.buffer);
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
      }
      renderer.dispose();
      renderer.forceContextLoss();
      return btoa(binary);
    }, preset);
    const bytes = Buffer.from(encoded, 'base64');
    // A reversible difference from the preceding pixel compresses the smooth skies well.
    const half = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
    for (let i = half.length - 1; i >= 4; i--) half[i] -= half[i - 4];
    const packed = gzipSync(bytes, {level: 9});
    console.log(preset, bytes.length, packed.length);
    writeFileSync('src/render/skyMaps/' + preset + '.bin', packed);
  }

  // Both layers of the normal half-resolution sheet, with their original byte encodings.
  const encoded = await page.evaluate(async () => {
    const { THREE, TextureBaker, DECAL_PARTS } = window;
    const renderer = new THREE.WebGLRenderer();
    renderer.debug.onShaderError = () => { throw Error('Decal bake shader failure'); };
    const baker = new TextureBaker(renderer, 1);
    const sheet = await baker.bakeParts(DECAL_PARTS, 1024, 4.5, 1, 2048);
    const gl = renderer.getContext();
    let binary = '';
    for (const attachment of [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]) {
      const bytes = new Uint8Array(1024 * 2048 * 4);
      gl.readBuffer(attachment);
      gl.readPixels(0, 0, 1024, 2048, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      if (gl.getError() || !bytes.some(x => x > 0)) throw Error('Invalid decal layer');
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
  });
  const bytes = Buffer.from(encoded, 'base64');
  const packed = gzipSync(bytes, {level: 9});
  console.log(bytes.length, packed.length);
  writeFileSync('src/render/materials/safeDecals.bin', packed);
} finally {
  await browser.close();
}
