import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/* Purely visual grade: contrast, teal-orange tint, vignette and fine grain.
   Runs on the linear HDR buffer before OutputPass does the tone mapping. */
export const CinematicShader = {
  name: 'CinematicShader',
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.018 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uWarm: { value: 0.055 },
    uCool: { value: 0.032 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uWarm;
    uniform float uCool;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = (c - 0.5) * uContrast + 0.5;
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(lum), c, uSaturation);
      c.r += uWarm * smoothstep(0.4, 1.0, c.r);
      c.b += uCool * smoothstep(0.4, 1.0, c.b);
      vec2 d = vUv - 0.5;
      c *= clamp(1.0 - uVignette * dot(d, d) * 2.2, 0.0, 1.0);
      c += (hash(vUv * 997.0) - 0.5) * uGrain;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }
  `,
};

export function createCinematicPass() {
  return new ShaderPass(CinematicShader);
}
