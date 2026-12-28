import * as THREE from 'three';
import type { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualityPreset } from '../types';

// Work in display space. The ordered screen-space pattern stays fixed when the camera moves.
const palette = /* glsl */ `
  {
    // Evaluate the 4x4 Bayer pattern arithmetically for the GLSL ES 1.00 OutputPass too.
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.);
    vec2 lo = mod(cell, 2.);
    vec2 hi = floor(cell * .5);
    float bayer4 = 8.*abs(lo.x-lo.y) + 4.*lo.y + 2.*abs(hi.x-hi.y) + hi.y;
    float threshold = (bayer4 - 7.5) / 16.;
    vec3 c = clamp(gl_FragColor.rgb, 0., 1.);
    float luma = dot(c, vec3(.25,.63,.12));
    c = mix(vec3(luma), c, 1.28);
    c = (c - .48) * 1.10 + .48;
    // Indigo shadows, pink midtones and warm cream highlights.
    c += vec3(.045,-.006,.098) * (1.-smoothstep(.12,.55,luma));
    c += vec3(.05,.005,-.045) * smoothstep(.5,1.,luma);
    vec3 steps = vec3(12.,14.,12.);
    c = floor(c * steps + .5 + threshold * .62) / steps;
    gl_FragColor.rgb = clamp(c, vec3(.045,.038,.113), vec3(1.,.982,.945));
  }
`;

// Direct rendering grades in the existing output shader. Ultra grades only after bloom,
// keeping all HDR intermediate buffers, reflections and shadow maps unquantized.
export function installPixelPalette(output: OutputPass): void {
  const chunks = THREE.ShaderChunk;
  if (!chunks.colorspace_fragment.includes('float bayer4')) {
    chunks.colorspace_fragment += '\n#ifdef TONE_MAPPING\n' + palette + '\n#endif\n';
  }
  output.material.fragmentShader = output.material.fragmentShader.replace(/}\s*$/, palette + '}');
}

export function pixelResolution(width: number, height: number, quality: QualityPreset, scale: number) {
  const budget = { fast: 360 * 216, high: 480 * 270, ultra: 640 * 360 }[quality];
  const ratio = Math.min(1, Math.sqrt(budget / Math.max(1, width * height)) * scale);
  return [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))];
}
