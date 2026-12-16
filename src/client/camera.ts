import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Scene } from "@babylonjs/core/scene.js";

const HALF_VIEW = 3;

export function createCamera(scene: Scene): ArcRotateCamera {
  const camera = new ArcRotateCamera("camera", Math.PI / 2, 0.35, 16, new Vector3(1.5, 0, 1.5), scene);
  camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 0.1;
  return camera;
}

export function resizeCamera(camera: ArcRotateCamera, aspect: number): void {
  const halfHeight = HALF_VIEW / Math.max(1, aspect);
  camera.orthoTop = halfHeight;
  camera.orthoBottom = -halfHeight;
  camera.orthoLeft = -halfHeight * aspect;
  camera.orthoRight = halfHeight * aspect;
}

export function followPlayer(camera: ArcRotateCamera, position: Vector3): void {
  const target = Vector3.Lerp(camera.target, new Vector3(position.x, 0, position.z), 0.08);
  camera.setTarget(target, false, false, true);
}
