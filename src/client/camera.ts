import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Scene } from "@babylonjs/core/scene.js";
import { MAZE } from "../shared/world.ts";

const HALF_VIEW = 3;

export function createCamera(scene: Scene): ArcRotateCamera {
  const camera = new ArcRotateCamera("camera", Math.PI / 2, 0.35, 16, new Vector3(1.5, 0, 1.5), scene);
  camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 0.1;
  return camera;
}

export function resizeCamera(camera: ArcRotateCamera, aspect: number, overview = false): void {
  const halfHeight = overview
    ? Math.max(MAZE[0].length / 2 / aspect, MAZE.length / 2 / Math.cos(camera.beta)) * 1.1
    : HALF_VIEW / Math.max(1, aspect);
  camera.orthoTop = halfHeight;
  camera.orthoBottom = -halfHeight;
  camera.orthoLeft = -halfHeight * aspect;
  camera.orthoRight = halfHeight * aspect;
}

export function showOverview(camera: ArcRotateCamera): void {
  camera.setTarget(new Vector3(MAZE[0].length / 2, 0, MAZE.length / 2), false, false, true);
}

export function followPlayer(camera: ArcRotateCamera, position: Vector3): void {
  const target = Vector3.Lerp(camera.target, new Vector3(position.x, 0, position.z), 0.08);
  camera.setTarget(target, false, false, true);
}
