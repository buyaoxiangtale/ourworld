import { AmbientLight, Color, DirectionalLight, SRGBColorSpace, type PerspectiveCamera, type Scene, type Texture } from 'three';
import type { MeshPhongMaterial } from 'three';
import { theme } from './theme';

/**
 * Photographic blue-marble appearance. The NASA day imagery carries the colour,
 * the GEBCO grayscale (loaded through globe.gl's bumpImageUrl) adds relief depth,
 * and a viewer-following key light keeps the whole disc evenly readable with no
 * sun-dependent terminator. Land tint and selected areas use separate surface meshes.
 */
export interface EarthAppearance {
  lights: (AmbientLight|DirectionalLight)[];
  /** Parent the key light to the camera so relief shading stays view-relative. */
  attachTo: (scene: Scene, camera: PerspectiveCamera) => void;
  /** Tune the Phong material globe.gl builds from our texture URLs. */
  configure: (material: MeshPhongMaterial, maxAnisotropy: number) => void;
  setMapBlend: (blend: number) => void;
  setMapLandMask: (mask: Texture) => void;
}
export function createEarthAppearance(): EarthAppearance {
  const ambient = new AmbientLight(0xffffff, 1.45);
  const key = new DirectionalLight(0xffffff, 1.2);
  const mapBlend = { value: 0 };
  const mapLandMask = { value: null as Texture|null };
  const mapLandMaskReady = { value: 0 };
  key.position.set(60, 90, 240); // direction only: from the viewer's upper front toward the globe centre
  const attachTo = (scene: Scene, camera: PerspectiveCamera) => { camera.add(key); scene.add(camera); };
  const configure = (material: MeshPhongMaterial, maxAnisotropy: number) => {
    if (material.map) { material.map.colorSpace = SRGBColorSpace; material.map.anisotropy = Math.min(maxAnisotropy, 4); }
    if (material.bumpMap) { material.bumpMap.anisotropy = Math.min(maxAnisotropy, 4); material.bumpScale = .6; }
    material.shininess = 3.5;
    material.specular = new Color(theme.seaShelf);
    material.onBeforeCompile = shader => {
      shader.uniforms.mapBlend = mapBlend;
      shader.uniforms.mapLandMask=mapLandMask;
      shader.uniforms.mapLandMaskReady=mapLandMaskReady;
      shader.fragmentShader = `uniform float mapBlend;\nuniform sampler2D mapLandMask;\nuniform float mapLandMaskReady;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `
        #include <map_fragment>
        if (mapBlend > 0.0) {
        vec3 photo = diffuseColor.rgb;
        float water = smoothstep(0.004, 0.048, photo.b - max(photo.r, photo.g) * 1.08);
        #ifdef USE_MAP
        if (mapLandMaskReady > 0.0) water = 1.0 - texture2D(mapLandMask, vMapUv).a;
        #endif
        float relief = smoothstep(0.025, 0.30, dot(photo, vec3(0.22, 0.68, 0.10)));
        float dry = smoothstep(0.015, 0.13, photo.r - photo.g);
        vec3 land = mix(vec3(0.022, 0.11, 0.10), vec3(0.095, 0.24, 0.16), relief);
        land = mix(land, vec3(0.29, 0.24, 0.13), dry * 0.65);
        vec3 sea = mix(vec3(0.013, 0.034, 0.093), vec3(0.034, 0.09, 0.16), relief);
        diffuseColor.rgb = mix(photo, mix(land, sea, water), mapBlend);
        }
      `);
    };
  };
  return { lights: [ambient, key], attachTo, configure, setMapBlend: blend => { mapBlend.value = blend; }, setMapLandMask: mask => {
    mapLandMask.value=mask;
    mapLandMaskReady.value=1;
  } };
}
