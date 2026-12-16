import assert from "node:assert/strict";
import test from "node:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Viewport } from "@babylonjs/core/Maths/math.viewport.js";
import { Scene } from "@babylonjs/core/scene.js";
import { createCamera, followPlayer, panOverview, pointerDirection, resizeCamera, showOverview } from "./camera.ts";
import { MAZE } from "../shared/world.ts";

test("camera follows without rotating and world directions match screen directions", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const camera = createCamera(scene);
  resizeCamera(camera, 1);
  const { alpha, beta, radius } = camera;

  for (let i = 0; i < 30; i++) {
    followPlayer(camera, new Vector3(4, 0.4, 3));
    camera.getViewMatrix(true);
  }
  assert.equal(camera.alpha, alpha);
  assert.equal(camera.beta, beta);
  assert.equal(camera.radius, radius);
  assert.ok(camera.target.x > 3 && camera.target.z > 2);

  const transform = camera.getViewMatrix().multiply(camera.getProjectionMatrix(true));
  const project = (point: Vector3) => Vector3.Project(point, Matrix.Identity(), transform, new Viewport(0, 0, 800, 800));
  const center = project(camera.target);
  const right = project(camera.target.add(new Vector3(1, 0, 0)));
  const up = project(camera.target.add(new Vector3(0, 0, -1)));
  assert.ok(right.x > center.x && Math.abs(right.y - center.y) < 0.01);
  assert.ok(up.y < center.y && Math.abs(up.x - center.x) < 0.01);
  engine.dispose();
});

test("mouse aim follows projected world directions with an offset camera and varied viewport sizes", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const camera = createCamera(scene);
  camera.setTarget(new Vector3(5, 0, 7), false, false, true);
  const player = new Vector3(5.5, 0.45, 6.7);
  for (const [width, height] of [[800, 800], [1200, 600], [400, 900]] as const) {
    resizeCamera(camera, width / height);
    const transform = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
    const project = (point: Vector3) => Vector3.Project(point, Matrix.Identity(), transform, new Viewport(0, 0, width, height));
    for (const [x, z] of [[1, 0], [0, -1], [-1, 1]] as const) {
      const pointer = project(player.add(new Vector3(x, 0, z)));
      const direction = pointerDirection(camera, player, pointer.x, pointer.y, width, height)!;
      const length = Math.hypot(x, z);
      assert.ok(Math.abs(direction.x - x / length) < 1e-5, JSON.stringify({ width, height, x, z, direction }));
      assert.ok(Math.abs(direction.z - z / length) < 1e-5, JSON.stringify({ width, height, x, z, direction }));
    }
    const center = project(player);
    assert.equal(pointerDirection(camera, player, center.x, center.y, width, height), null);
  }
  engine.dispose();
});

test("admin overview fits the entire maze at different aspect ratios", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = createCamera(scene);
  for (const aspect of [0.4, 1, 16 / 9, 4]) {
    resizeCamera(camera, aspect, true);
    showOverview(camera);
    assert.ok(camera.orthoRight! - camera.orthoLeft! >= MAZE[0].length);
    assert.ok((camera.orthoTop! - camera.orthoBottom!) * Math.cos(camera.beta) >= MAZE.length);
    assert.equal(camera.target.x, MAZE[0].length / 2);
    assert.equal(camera.target.z, MAZE.length / 2);
  }
  engine.dispose();
});

test("admin zoom scales the overview without shifting its center", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = createCamera(scene);
  resizeCamera(camera, 16 / 9, true);
  showOverview(camera);
  const initialWidth = camera.orthoRight! - camera.orthoLeft!;
  const initialHeight = camera.orthoTop! - camera.orthoBottom!;
  resizeCamera(camera, 16 / 9, true, 2);
  showOverview(camera);
  assert.equal(camera.orthoRight! - camera.orthoLeft!, initialWidth / 2);
  assert.equal(camera.orthoTop! - camera.orthoBottom!, initialHeight / 2);
  assert.equal(camera.target.x, MAZE[0].length / 2);
  assert.equal(camera.target.z, MAZE.length / 2);
  engine.dispose();
});

test("admin drag pans the maze and clamps the view to its bounds", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = createCamera(scene);
  resizeCamera(camera, 1, true, 2);
  showOverview(camera);
  const centerX = camera.target.x;
  const centerZ = camera.target.z;
  panOverview(camera, 100, 100, 800, 800);
  assert.ok(camera.target.x < centerX);
  assert.ok(camera.target.z < centerZ);

  panOverview(camera, 10_000, 10_000, 800, 800);
  const halfWidth = Math.min((camera.orthoRight! - camera.orthoLeft!) / 2, MAZE[0].length / 2);
  const halfDepth = Math.min((camera.orthoTop! - camera.orthoBottom!) / (2 * Math.cos(camera.beta)), MAZE.length / 2);
  assert.equal(camera.target.x, halfWidth);
  assert.equal(camera.target.z, halfDepth);
  engine.dispose();
});

test("zoom limits the visible maze area at portrait, landscape, and ultrawide aspects", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = createCamera(scene);
  for (const aspect of [0.4, 1, 16 / 9, 4]) {
    resizeCamera(camera, aspect);
    const width = camera.orthoRight! - camera.orthoLeft!;
    const height = camera.orthoTop! - camera.orthoBottom!;
    assert.ok(width <= 6.001);
    assert.ok(height / Math.cos(camera.beta) < 10);
    assert.ok(Math.abs(width / height - aspect) < 0.00001);
  }
  engine.dispose();
});
