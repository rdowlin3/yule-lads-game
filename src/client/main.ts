import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Scene } from "@babylonjs/core/scene";
import { Client } from "colyseus.js";
import type { Room } from "colyseus.js";
import { MAZE } from "../shared/world.ts";
import type { Snapshot } from "../shared/world.ts";
import { createCamera, followPlayer, resizeCamera } from "./camera.ts";
import "./style.css";

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}

const canvas = element<HTMLCanvasElement>("#game");
const status = element<HTMLDivElement>("#status");
const notice = element<HTMLDivElement>("#notice");
const battlePanel = element<HTMLElement>("#battle");
const attackButton = element<HTMLButtonElement>("#attack");
const interactButton = element<HTMLButtonElement>("#interact");
const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false });
engine.setHardwareScalingLevel(Math.max(1, window.devicePixelRatio / 1.5));
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.75, 0.84, 0.82, 1);
const camera = createCamera(scene);
const light = new HemisphericLight("daylight", new Vector3(0, 1, 0), scene);
light.intensity = 0.9;

function material(name: string, color: string): StandardMaterial {
  const result = new StandardMaterial(name, scene);
  result.diffuseColor = Color3.FromHexString(color);
  result.specularColor = Color3.Black();
  return result;
}

const floorMaterial = material("snow", "#dce9df");
const wallMaterial = material("pine", "#426b5e");
const topMaterial = material("wall-top", "#719888");
const playerMaterial = material("player", "#d9825f");
const otherMaterial = material("other", "#d9b560");
const npcMaterial = material("npc", "#87679b");
const itemMaterial = material("item", "#4398b4");
const ground = MeshBuilder.CreateGround("ground", { width: 11, height: 10 }, scene);
ground.position = new Vector3(5.5, -0.02, 5);
ground.material = floorMaterial;

for (let z = 0; z < MAZE.length; z++) {
  for (let x = 0; x < MAZE[z]!.length; x++) {
    if (MAZE[z]![x] !== "#") continue;
    const wall = MeshBuilder.CreateBox(`wall-${x}-${z}`, { width: 0.96, height: 0.65, depth: 0.96 }, scene);
    wall.position.set(x + 0.5, 0.325, z + 0.5);
    wall.material = wallMaterial;
    const top = MeshBuilder.CreateBox(`top-${x}-${z}`, { width: 0.98, height: 0.1, depth: 0.98 }, scene);
    top.position.set(x + 0.5, 0.67, z + 0.5);
    top.material = topMaterial;
  }
}

const avatars = new Map<string, { mesh: ReturnType<typeof MeshBuilder.CreateSphere>; target: Vector3 }>();
const itemMeshes = new Map<string, ReturnType<typeof MeshBuilder.CreateBox>>();
let room: Room | undefined;
let latest: Snapshot = { entities: [], battles: [], items: [] };
let messageTimer: ReturnType<typeof setTimeout> | undefined;
const keys = new Set<string>();
const touches = new Map<number, { x: number; z: number }>();

function showNotice(text: string): void {
  notice.textContent = text;
  if (messageTimer) clearTimeout(messageTimer);
  messageTimer = setTimeout(() => {
    notice.textContent = "Find someone nearby and press interact.";
  }, 6000);
}

function updateSnapshot(snapshot: Snapshot): void {
  latest = snapshot;
  // Detach before removing avatars so dropped items are not disposed with their former carrier.
  for (const mesh of itemMeshes.values()) mesh.parent = null;
  const present = new Set(snapshot.entities.map((entity) => entity.id));
  for (const [id, avatar] of avatars) {
    if (!present.has(id)) {
      avatar.mesh.dispose();
      avatars.delete(id);
    }
  }
  for (const entity of snapshot.entities) {
    let avatar = avatars.get(entity.id);
    if (!avatar) {
      const mesh = MeshBuilder.CreateSphere(`avatar-${entity.id}`, { diameter: 0.64, segments: 12 }, scene);
      mesh.position.set(entity.x, 0.4, entity.z);
      mesh.material = entity.kind === "npc" ? npcMaterial : entity.id === room?.sessionId ? playerMaterial : otherMaterial;
      avatar = { mesh, target: mesh.position.clone() };
      avatars.set(entity.id, avatar);
    }
    avatar.target.set(entity.x, 0.4, entity.z);
  }
  const presentItems = new Set(snapshot.items.map((item) => item.id));
  for (const [id, mesh] of itemMeshes) {
    if (!presentItems.has(id)) {
      mesh.dispose();
      itemMeshes.delete(id);
    }
  }
  for (const item of snapshot.items) {
    let mesh = itemMeshes.get(item.id);
    if (!mesh) {
      mesh = MeshBuilder.CreateBox(`item-${item.id}`, { size: 0.35 }, scene);
      mesh.material = itemMaterial;
      itemMeshes.set(item.id, mesh);
    }
    const carrier = item.carrierId ? avatars.get(item.carrierId) : undefined;
    if (carrier) {
      mesh.parent = carrier.mesh;
      mesh.position.set(0.5, 0.05, 0);
    } else {
      mesh.position.set(item.x, 0.175, item.z);
    }
  }
  updateBattle();
}

function updateBattle(): void {
  const self = latest.entities.find((entity) => entity.id === room?.sessionId);
  const battle = latest.battles.find((item) => item.id === self?.battleId);
  battlePanel.hidden = !battle;
  if (!battle || !self) return;
  const opponentId = battle.first === self.id ? battle.second : battle.first;
  const opponent = latest.entities.find((entity) => entity.id === opponentId);
  const myHp = battle.first === self.id ? battle.firstHp : battle.secondHp;
  const theirHp = battle.first === self.id ? battle.secondHp : battle.firstHp;
  element("#battle-title").textContent = `You vs. ${opponent?.name ?? "opponent"}`;
  element("#battle-health").textContent = `Your hearts: ${"♥".repeat(myHp)}  ·  Their hearts: ${"♥".repeat(theirHp)}`;
  element("#battle-log").textContent = `${battle.log} ${battle.turn === self.id ? "Your turn!" : "Waiting for their turn..."}`;
  attackButton.disabled = battle.turn !== self.id;
}

function sendMovement(): void {
  if (!room) return;
  let x = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
  let z = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
  for (const direction of touches.values()) {
    x += direction.x;
    z += direction.z;
  }
  room.send("move", { x: Math.sign(x), z: Math.sign(z) });
}

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright", "e"].includes(key)) {
    event.preventDefault();
    keys.add(key);
    if (key === "e" && !event.repeat) room?.send("interact");
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => { keys.clear(); touches.clear(); sendMovement(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { keys.clear(); touches.clear(); sendMovement(); }
});

document.querySelectorAll<HTMLButtonElement>(".dpad button").forEach((button) => {
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, { x: Number(button.dataset.x), z: Number(button.dataset.z) });
    sendMovement();
  });
  const release = (event: PointerEvent) => { touches.delete(event.pointerId); sendMovement(); };
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
});
interactButton.addEventListener("click", () => room?.send("interact"));
attackButton.addEventListener("click", () => room?.send("attack"));
setInterval(sendMovement, 100);

function resize(): void {
  engine.resize();
  const aspect = engine.getRenderWidth() / engine.getRenderHeight();
  resizeCamera(camera, aspect);
}
window.addEventListener("resize", resize);
resize();
engine.runRenderLoop(() => {
  for (const avatar of avatars.values()) {
    avatar.mesh.position = Vector3.Lerp(avatar.mesh.position, avatar.target, 0.2);
  }
  const self = room && avatars.get(room.sessionId);
  if (self) followPlayer(camera, self.mesh.position);
  scene.render();
});

async function connect(): Promise<void> {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const serverUrl = import.meta.env.VITE_GAME_SERVER_URL || `${protocol}//${location.hostname}:2567`;
  try {
    room = await new Client(serverUrl).joinOrCreate("maze");
    status.textContent = "●  IN THE MAZE";
    room.onMessage("snapshot", (snapshot: Snapshot) => updateSnapshot(snapshot));
    room.onMessage("notice", (text: string) => showNotice(text));
    room.onLeave(() => {
      status.textContent = "DISCONNECTED";
      showNotice("Connection lost. Refresh the page to rejoin.");
      room = undefined;
      battlePanel.hidden = true;
    });
    room.onError((_code, message) => showNotice(`Connection error: ${message}`));
  } catch (error) {
    status.textContent = "OFFLINE";
    showNotice("Could not connect to the game server. Check that it is running, then refresh.");
    console.error("Could not connect to the game server:", error);
  }
}

void connect();
