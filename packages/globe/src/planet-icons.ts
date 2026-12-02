import {
  ACESFilmicToneMapping, CanvasTexture, DirectionalLight, Group, HemisphereLight,
  Mesh, MeshPhysicalMaterial, OrthographicCamera, Scene, SphereGeometry,
  SRGBColorSpace, TextureLoader, TorusGeometry, WebGLRenderer, type MeshPhysicalMaterialParameters,
} from 'three';

export type PlanetIcon = 'earth' | 'community' | 'chat' | 'profile';
export const planetRotationMs = 8000;
const porcelain = 0xd6d6d6;

function ceramic(parameters: MeshPhysicalMaterialParameters = {}) {
  return new MeshPhysicalMaterial({
    color: porcelain,
    roughness: .88,
    metalness: 0,
    specularIntensity: .15,
    ...parameters,
  });
}

function makeTexture(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, paint: canvas.getContext('2d')! };
}

function colourTexture(canvas: HTMLCanvasElement) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

async function earthMaterial(textures: URL) {
  const loader = new TextureLoader();
  const [image, bump] = await Promise.all([
    loader.loadAsync(new URL('earth-day.jpg?v=4k', textures).href),
    loader.loadAsync(new URL('earth-topology.png', textures).href),
  ]);
  image.colorSpace = SRGBColorSpace;
  const material = ceramic({ map: image, bumpMap: bump, bumpScale: .06 });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float land = smoothstep(0.018, 0.20, dot(sampledDiffuseColor.rgb, vec3(0.24, 0.62, 0.14)));
      diffuseColor.rgb = mix(vec3(0.34), vec3(0.91), land);
    `);
  };
  return material;
}

function communityMaterial() {
  const { canvas, paint } = makeTexture(512, 256);
  const pixels = paint.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const longitude = x / canvas.width * Math.PI * 2;
      const latitude = y / canvas.height * Math.PI;
      const band = latitude + Math.sin(3 * longitude + latitude * 2) * .022
        + Math.sin(6 * longitude - latitude) * .012;
      const storm = Math.sin(4 * longitude + 4 * latitude) * Math.sin(latitude) ** 5;
      const grey = 229 + 5 * Math.sin(17 * band) + 2 * Math.sin(36 * band) + 7 * storm;
      const i = (y * canvas.width + x) * 4;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = grey;
      pixels.data[i + 3] = 255;
    }
  }
  paint.putImageData(pixels, 0, 0);
  return ceramic({ map: colourTexture(canvas) });
}

function engraveSmile(paint: CanvasRenderingContext2D, carve: CanvasRenderingContext2D) {
  const stroke = (context: CanvasRenderingContext2D, width: number, color: string | CanvasGradient, offset = 0) => {
    context.lineWidth = width;
    context.lineCap = 'round';
    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(92, 140 + offset);
    context.quadraticCurveTo(128, 166 + offset, 164, 140 + offset);
    context.stroke();
  };

  // A porcelain-coloured lower lip and a shallow shadow suggest a cut in the clay.
  const shade = paint.createLinearGradient(92, 0, 164, 0);
  shade.addColorStop(0, '#4b4b4b');
  shade.addColorStop(.25, '#2d2d2d');
  shade.addColorStop(.75, '#2d2d2d');
  shade.addColorStop(1, '#4b4b4b');
  stroke(paint, 10, '#cecece', 1.3);
  stroke(paint, 7, shade);
  stroke(carve, 11, '#b3b3b3');
  stroke(carve, 7, '#909090');
}

function faceMaterial(kind: 'chat' | 'profile') {
  const { canvas, paint } = makeTexture(512, 256);
  const { canvas: relief, paint: carve } = makeTexture(512, 256);
  carve.fillStyle = '#c6c6c6';
  carve.fillRect(0, 0, relief.width, relief.height);
  const dots = [96, 128, 160];

  const drawDots = (context: CanvasRenderingContext2D, color: string) => {
    context.fillStyle = color;
    dots.forEach(x => {
      context.beginPath();
      context.arc(x, 125, 8, 0, Math.PI * 2);
      context.fill();
    });
  };

  paint.fillStyle = '#fff';
  paint.fillRect(0, 0, canvas.width, canvas.height);
  const map = colourTexture(canvas);
  const bumpMap = new CanvasTexture(relief);
  if (kind === 'profile') engraveSmile(paint, carve);
  else {
    drawDots(paint, '#333');
    drawDots(carve, '#656565');
  }

  const emission = kind === 'chat' ? makeTexture(512, 256) : undefined;
  const emissiveMap = emission ? colourTexture(emission.canvas) : null;
  const material = ceramic({ map, bumpMap, bumpScale: .042, emissive: 0xffffff, emissiveMap, emissiveIntensity: emissiveMap ? 1.5 : 0 });
  return {
    material,
    lightDot(index: number) {
      if (!emission || !emissiveMap) return;
      const { paint: light } = emission;
      light.fillStyle = '#000';
      light.fillRect(0, 0, canvas.width, canvas.height);
      if (index >= 0) {
        const x = dots[index];
        const glow = light.createRadialGradient(x, 125, 6, x, 125, 20);
        glow.addColorStop(0, '#fff');
        glow.addColorStop(.4, '#555');
        glow.addColorStop(1, '#000');
        light.fillStyle = glow;
        light.fillRect(x - 20, 105, 40, 40);
      }
      emissiveMap.needsUpdate = true;
    },
  };
}

export async function createPlanetIcon(
  kind: PlanetIcon,
  readPixels = false,
  textures = new URL('textures/', document.baseURI),
) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: readPixels });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = .98;
  const scene = new Scene();
  const camera = new OrthographicCamera(-1.22, 1.22, 1.22, -1.22, .1, 20);
  camera.position.set(0, .18, 5);
  camera.lookAt(0, 0, 0);

  scene.add(new HemisphereLight(0xffffff, kind === 'profile' ? 0x9d9d9d : 0x535353, 1.35));
  const key = new DirectionalLight(0xffffff, 1.75);
  key.position.set(-3, 4, 4);
  const edge = new DirectionalLight(0xffffff, .45);
  edge.position.set(3, 1, -3);
  scene.add(key, edge);

  const tilt = new Group();
  const spin = new Group();
  tilt.add(spin);
  scene.add(tilt);
  let lightDot: ((index: number) => void) | undefined;

  switch (kind) {
    case 'earth':
      tilt.rotation.set(.12, 0, -.22);
      spin.add(new Mesh(new SphereGeometry(.96, 52, 36), await earthMaterial(textures)));
      break;
    case 'community': {
      tilt.rotation.set(.62, 0, .35);
      spin.add(new Mesh(new SphereGeometry(.76, 48, 32), communityMaterial()));
      for (const [radius, thickness, color] of [[.91, .035, 0xc0c0c0], [.99, .046, 0xdfdfdf], [1.067, .028, 0xf6f6f6]]) {
        const ring = new Mesh(new TorusGeometry(radius, thickness, 16, 96), ceramic({ color, roughness: .45 }));
        ring.rotation.x = Math.PI / 2;
        tilt.add(ring);
      }
      break;
    }
    case 'chat':
    case 'profile': {
      const face = faceMaterial(kind);
      lightDot = face.lightDot;
      spin.add(new Mesh(new SphereGeometry(.94, 56, 40), face.material));
      break;
    }
  }

  return {
    canvas: renderer.domElement,
    resize(size: number, ratio = 1) { renderer.setPixelRatio(ratio); renderer.setSize(size, size, false); },
    render(turn: number) {
      if (kind === 'earth' || kind === 'community') {
        spin.rotation.y = turn * Math.PI * 2 + (kind === 'earth' ? -.7 : 0);
      } else if (kind === 'chat') {
        lightDot?.(turn < 0 ? -1 : Math.min(2, Math.floor(turn * 3)));
      }
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse(object => {
        if (object instanceof Mesh && object.material instanceof MeshPhysicalMaterial) {
          object.material.map?.dispose();
          object.material.bumpMap?.dispose();
          object.material.emissiveMap?.dispose();
          object.material.dispose();
          object.geometry.dispose();
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
