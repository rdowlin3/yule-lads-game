import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Viewport } from "@babylonjs/core/Maths/math.viewport.js";
import type { Scene } from "@babylonjs/core/scene.js";
import { MAZE } from "../shared/world.ts";

const HALF_VIEW = 3;

export function createCamera(scene: Scene): ArcRotateCamera {
  const camera = new ArcRotateCamera("camera", Math.PI / 2, 0.35, 16, new Vector3(1.5, 0, 1.5), scene);
  camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 0.1;
  return camera;
}

export function resizeCamera(camera: ArcRotateCamera, aspect: number, overview = false, zoom = 1): void {
  const halfHeight = overview
    ? Math.max(MAZE[0].length / 2 / aspect, MAZE.length / 2 / Math.cos(camera.beta)) * 1.1
    : HALF_VIEW / Math.max(1, aspect);
  const overviewZoom = overview ? Math.max(1, zoom) : 1;
  camera.orthoTop = halfHeight / overviewZoom;
  camera.orthoBottom = -halfHeight / overviewZoom;
  camera.orthoLeft = -halfHeight * aspect / overviewZoom;
  camera.orthoRight = halfHeight * aspect / overviewZoom;
}

export function showOverview(camera: ArcRotateCamera): void {
  camera.setTarget(new Vector3(MAZE[0].length / 2, 0, MAZE.length / 2), false, false, true);
}

export function panOverview(camera: ArcRotateCamera, deltaX: number, deltaY: number, viewportWidth: number, viewportHeight: number): void {
  if (viewportWidth <= 0 || viewportHeight <= 0) return;
  const worldWidth = camera.orthoRight! - camera.orthoLeft!;
  const worldDepth = (camera.orthoTop! - camera.orthoBottom!) / Math.cos(camera.beta);
  const halfWidth = Math.min(worldWidth / 2, MAZE[0].length / 2);
  const halfDepth = Math.min(worldDepth / 2, MAZE.length / 2);
  const targetX = camera.target.x - deltaX * worldWidth / viewportWidth;
  const targetZ = camera.target.z - deltaY * worldDepth / viewportHeight;
  camera.setTarget(new Vector3(
    Math.min(MAZE[0].length - halfWidth, Math.max(halfWidth, targetX)),
    camera.target.y,
    Math.min(MAZE.length - halfDepth, Math.max(halfDepth, targetZ)),
  ), false, false, true);
}

export function followPlayer(camera: ArcRotateCamera, position: Vector3): void {
  const target = Vector3.Lerp(camera.target, new Vector3(position.x, 0, position.z), 0.08);
  camera.setTarget(target, false, false, true);
}

export function pointerDirection(
  camera: ArcRotateCamera, position: Vector3, x: number, y: number, width: number, height: number,
): { x: number; z: number } | null {
  if (width <= 0 || height <= 0) return null;
  const transform = camera.getViewMatrix().multiply(camera.getProjectionMatrix());
  const projected = Vector3.Project(position, Matrix.Identity(), transform, new Viewport(0, 0, width, height));
  const dx = (x - projected.x) * (camera.orthoRight! - camera.orthoLeft!) / width;
  const dz = (y - projected.y) * (camera.orthoTop! - camera.orthoBottom!) / (height * Math.cos(camera.beta));
  const length = Math.hypot(dx, dz);
  if (length < 0.001 || !Number.isFinite(length)) return null;
  return { x: dx / length, z: dz / length };
}
