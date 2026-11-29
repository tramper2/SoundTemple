import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const loader = new GLTFLoader();

export interface GlbSlotOptions {
  /** Path under public/, e.g. "/models/pagoda.glb" */
  url: string;
  /** Desired height in meters (world units) after auto-normalization */
  targetHeight: number;
  /** Optional X rotation in radians (e.g. -Math.PI / 2 for Z-up 3D scans) */
  rotationX?: number;
  /** Optional Y rotation in radians */
  rotationY?: number;
}

/**
 * Attempts to load a custom GLB model from `public/models/`.
 * If the file exists, normalizes its scale to `targetHeight`, aligns its bottom to y = 0,
 * enables shadows, and replaces the children of `hostGroup`.
 * If the file does not exist (404), silently keeps the existing procedural fallback.
 */
export async function tryReplaceWithGlb(
  hostGroup: THREE.Group,
  options: GlbSlotOptions,
): Promise<boolean> {
  const base = import.meta.env.BASE_URL || "/";
  const resolvedUrl = options.url.startsWith("/")
    ? `${base}${options.url.slice(1)}`
    : options.url;
  try {
    const head = await fetch(resolvedUrl, { method: "HEAD" });
    if (!head.ok) return false;
    const contentType = head.headers.get("content-type") || "";
    if (contentType.includes("text/html")) {
      // Vite SPA fallback returned index.html instead of a binary model
      return false;
    }

    const gltf = await loader.loadAsync(resolvedUrl);
    const model = gltf.scene;

    // Apply orientation fixes BEFORE computing bounding box (handles Z-up scans)
    if (options.rotationX) {
      model.rotation.x = options.rotationX;
    }
    if (options.rotationY) {
      model.rotation.y = options.rotationY;
    }
    model.updateMatrixWorld(true);

    // Normalize size & align base to y = 0
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const wrapper = new THREE.Group();
    wrapper.add(model);

    if (size.y > 0.0001) {
      const scale = options.targetHeight / size.y;
      wrapper.scale.setScalar(scale);
      wrapper.position.set(
        -center.x * scale,
        -box.min.y * scale,
        -center.z * scale,
      );
    }

    model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // Replace procedural fallback children
    while (hostGroup.children.length > 0) {
      hostGroup.remove(hostGroup.children[0]);
    }
    hostGroup.add(wrapper);
    console.info(`[ModelLoader] Loaded custom GLB: ${options.url}`);
    return true;
  } catch {
    return false;
  }
}
