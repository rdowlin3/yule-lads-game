import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { Client } from "colyseus.js";
import type { Room } from "colyseus.js";
import { HEALING_ANIMATION_MS, MAX_HEALTH, MAZE, PLAYER_COLORS, ROLL_DURATION_MS } from "../shared/world.ts";
import type { Battle, BattleAction, ItemType, RoomSnapshot, SessionRole, Snapshot } from "../shared/world.ts";
import { createCamera, followPlayer, panOverview, pointerDirection, resizeCamera, showOverview } from "./camera.ts";
import "./style.css";

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}

const canvas = element<HTMLCanvasElement>("#game");
const status = element<HTMLDivElement>("#status");
const notice = element<HTMLDivElement>("#notice");
const battleHistory = element<HTMLElement>("#battle-history");
const battleHistoryList = element<HTMLElement>("#battle-history-list");
const adminZoomControls = element<HTMLElement>("#admin-zoom");
const adminZoomButtons = adminZoomControls.querySelectorAll<HTMLButtonElement>("button[data-zoom]");
const battlePanel = element<HTMLElement>("#battle");
const giftPanel = element<HTMLElement>("#gift");
const giftButtons = document.querySelectorAll<HTMLButtonElement>("[data-gift]");
const interactButton = element<HTMLButtonElement>("#interact");
const throwButton = element<HTMLButtonElement>("#throw");
const resultPanel = element<HTMLElement>("#result");
const joinPanel = element<HTMLElement>("#join-panel");
const waitingPanel = element<HTMLElement>("#waiting-panel");
const joinForm = element<HTMLFormElement>("#join-form");
const joinButton = element<HTMLButtonElement>("#join-button");
const startButton = element<HTMLButtonElement>("#start-game");
const battleButtons = document.querySelectorAll<HTMLButtonElement>(".battle-actions button");
const battleRoll = element<HTMLElement>("#battle-roll");
const rollWheel = element<HTMLElement>("#roll-wheel");
const rollLegend = element<HTMLElement>("#roll-legend");
const rollOutcome = element<HTMLElement>("#roll-outcome");
const rollColors = ["#4e8d70", "#c7775c", "#d3b05e"];
const colorOptions = element<HTMLElement>("#player-colors");
PLAYER_COLORS.forEach((color, index) => {
  const label = document.createElement("label");
  label.className = "color-option";
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "color";
  input.value = color;
  input.checked = index === 0;
  input.setAttribute("aria-label", `Color ${index + 1}: ${color}`);
  const swatch = document.createElement("span");
  swatch.style.backgroundColor = color;
  label.append(input, swatch);
  colorOptions.append(label);
});
const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false });
// Render at up to 2x native resolution; capped to protect phone GPUs.
engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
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
const avatarMaterials = new Map<string, StandardMaterial>();
const characterTokenConfigs = {
  npc: { image: "/assets/characters/yule-cat-cursed.png", width: 1.15, height: 1.6, frontSide: "bottom", mirrorWhen: null },
  santa: { image: "/assets/characters/santa.png", width: 1.2, height: 1.6, frontSide: "left", mirrorWhen: "right" },
  gryla: { image: "/assets/characters/gryla.png", width: 1.5, height: 1.6, frontSide: "right", mirrorWhen: "left" },
} as const;
const characterTokens = new Map<string, {
  material: StandardMaterial;
  width: number;
  height: number;
  frontSide: "bottom" | "left" | "right";
  mirrorWhen: "left" | "right" | null;
}>();
for (const [id, config] of Object.entries(characterTokenConfigs)) {
  const texture = new Texture(config.image, scene);
  texture.hasAlpha = true;
  texture.anisotropicFilteringLevel = 4;
  const tokenMaterial = new StandardMaterial(`${id}-token`, scene);
  tokenMaterial.diffuseTexture = texture;
  tokenMaterial.useAlphaFromDiffuseTexture = true;
  tokenMaterial.emissiveColor = Color3.White();
  tokenMaterial.disableLighting = true;
  tokenMaterial.backFaceCulling = false;
  characterTokens.set(id, {
    material: tokenMaterial,
    width: config.width,
    height: config.height,
    frontSide: config.frontSide,
    mirrorWhen: config.mirrorWhen,
  });
}
const itemImageConfigs = {
  sword: { image: "/assets/items/sword.webp", width: 0.52, height: 0.52 },
  shield: { image: "/assets/items/shield.png", width: 0.5, height: 0.52 },
  eggnog: { image: "/assets/items/eggnog.png", width: 0.28, height: 0.62 },
  key: { image: "/assets/items/key.png", width: 0.32, height: 0.55 },
} as const satisfies Record<Exclude<ItemType, "snowball">, { image: string; width: number; height: number }>;
const itemMaterials = new Map<string, StandardMaterial>();
for (const [type, config] of Object.entries(itemImageConfigs)) {
  const texture = new Texture(config.image, scene);
  texture.hasAlpha = true;
  texture.anisotropicFilteringLevel = 4;
  const itemMaterial = new StandardMaterial(`item-${type}`, scene);
  itemMaterial.diffuseTexture = texture;
  itemMaterial.useAlphaFromDiffuseTexture = true;
  itemMaterial.emissiveColor = Color3.White();
  itemMaterial.disableLighting = true;
  itemMaterial.backFaceCulling = false;
  itemMaterials.set(type, itemMaterial);
}
const safeTexture = new Texture("/assets/props/safe.png", scene);
safeTexture.hasAlpha = true;
safeTexture.anisotropicFilteringLevel = 4;
const safeMaterial = new StandardMaterial("safe", scene);
safeMaterial.diffuseTexture = safeTexture;
safeMaterial.useAlphaFromDiffuseTexture = true;
safeMaterial.emissiveColor = Color3.White();
safeMaterial.disableLighting = true;
safeMaterial.backFaceCulling = false;
const safeMesh = MeshBuilder.CreatePlane("safe", { width: 0.64, height: 0.9 }, scene);
safeMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
safeMesh.material = safeMaterial;
const snowballMaterial = material("snowball-projectile", "#ffffff");
const snowballShadowMaterial = material("snowball-shadow", "#68756f");
snowballShadowMaterial.alpha = 0.28;
snowballShadowMaterial.disableLighting = true;
snowballShadowMaterial.backFaceCulling = false;
const candyRed = material("candy-red", "#c7484b");
const candyWhite = material("candy-white", "#fff9ec");
const healingTexture = new DynamicTexture("healing", { width: 256, height: 128 }, scene, false);
healingTexture.hasAlpha = true;
const healingContext = healingTexture.getContext();
healingContext.font = 'bold 82px "Segoe UI Symbol", sans-serif';
healingContext.lineJoin = "round";
healingContext.lineWidth = 9;
healingContext.strokeStyle = "#174f3a";
const healingTextX = (256 - healingContext.measureText("+♥").width) / 2;
healingContext.strokeText("+♥", healingTextX, 99);
healingContext.fillStyle = "#b5ffbd";
healingContext.fillText("+♥", healingTextX, 99);
healingTexture.update();
const healingMaterial = new StandardMaterial("healing", scene);
healingMaterial.diffuseTexture = healingTexture;
healingMaterial.useAlphaFromDiffuseTexture = true;
healingMaterial.emissiveColor = Color3.White();
healingMaterial.disableLighting = true;
healingMaterial.backFaceCulling = false;
const ground = MeshBuilder.CreateGround("ground", { width: MAZE[0].length, height: MAZE.length }, scene);
ground.position = new Vector3(MAZE[0].length / 2, -0.02, MAZE.length / 2);
ground.material = floorMaterial;

let wallTemplate: ReturnType<typeof MeshBuilder.CreateBox> | undefined;
let topTemplate: ReturnType<typeof MeshBuilder.CreateBox> | undefined;
for (let z = 0; z < MAZE.length; z++) {
  for (let x = 0; x < MAZE[z]!.length; x++) {
    if (MAZE[z]![x] !== "#") continue;
    if (!wallTemplate || !topTemplate) {
      wallTemplate = MeshBuilder.CreateBox("wall", { width: 0.96, height: 0.65, depth: 0.96 }, scene);
      wallTemplate.material = wallMaterial;
      topTemplate = MeshBuilder.CreateBox("wall-top", { width: 0.98, height: 0.1, depth: 0.98 }, scene);
      topTemplate.material = topMaterial;
      wallTemplate.position.set(x + 0.5, 0.325, z + 0.5);
      topTemplate.position.set(x + 0.5, 0.67, z + 0.5);
      continue;
    }
    const wall = wallTemplate.createInstance(`wall-${x}-${z}`);
    wall.position.set(x + 0.5, 0.325, z + 0.5);
    const top = topTemplate.createInstance(`top-${x}-${z}`);
    top.position.set(x + 0.5, 0.67, z + 0.5);
  }
}

type Avatar = {
  mesh: ReturnType<typeof MeshBuilder.CreateSphere>;
  token: ReturnType<typeof MeshBuilder.CreatePlane> | null;
  tokenFrontSide: "bottom" | "left" | "right";
  tokenMirrorWhen: "left" | "right" | null;
  label: ReturnType<typeof MeshBuilder.CreatePlane>;
  labelTexture: DynamicTexture;
  battleIndicator: ReturnType<typeof MeshBuilder.CreatePlane>;
  battleIndicatorTexture: DynamicTexture;
  healingIndicator: ReturnType<typeof MeshBuilder.CreatePlane>;
  healingEndsAt: number;
  target: Vector3;
  motion: AvatarMotion | null;
};
type AvatarMotion =
  | { kind: "attack"; startedAt: number; direction: Vector3 }
  | { kind: "flee"; startedAt: number; from: Vector3 };
type CandyTransfer = { mesh: TransformNode; from: Vector3; to: Vector3; startedAt: number };
const avatars = new Map<string, Avatar>();
const itemMeshes = new Map<string, Mesh>();
const snowballItemShadows = new Map<string, Mesh>();
const projectileMeshes = new Map<string, Mesh>();
const projectileShadows = new Map<string, Mesh>();
const candyMeshes = new Map<string, TransformNode>();
const candyTransfers = new Map<string, CandyTransfer>();
const animatedBattleResults = new Set<string>();
let room: Room | undefined;
let latest: Snapshot = { entities: [], battles: [], items: [], safe: { x: 0, z: 0 }, projectiles: [], candyCanes: [], result: null, serverTime: 0 };
let role: SessionRole = "unjoined";
let phase: RoomSnapshot["phase"] = "lobby";
let adminZoom = 1;
let pendingChoice: { battleId: string; round: number; action: BattleAction } | null = null;
let displayedRoll: string | null = null;
let giftAvailable = false;
let giftPending = false;
let messageTimer: ReturnType<typeof setTimeout> | undefined;
let panPointer: { id: number; x: number; y: number } | null = null;
let mousePosition: { x: number; y: number } | null = null;
let movementDirection: { x: number; z: number } | null = null;
let mouseDirection: { x: number; z: number } | null = null;
const keys = new Set<string>();
const touches = new Map<number, { x: number; z: number }>();
const ATTACK_ANIMATION_MS = 480;
const FLEE_ANIMATION_MS = 750;
const CANDY_TRANSFER_ANIMATION_MS = 700;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const cameraRight = new Vector3(1, 0, 0);
const cameraUp = new Vector3(0, 1, 0);

function updateCharacterTokenOrientation(avatar: Avatar): void {
  if (!avatar.token) return;
  const direction = avatar.motion?.kind === "attack"
    ? avatar.motion.direction
    : avatar.target.subtract(avatar.mesh.position);
  if (direction.lengthSquared() < 0.000001) return;
  const screenX = Vector3.Dot(direction, camera.getDirection(cameraRight));
  const screenY = -Vector3.Dot(direction, camera.getDirection(cameraUp));
  let mirrored = avatar.token.scaling.x < 0;
  if (Math.abs(screenX) > 0.000001 && avatar.tokenMirrorWhen) {
    mirrored = avatar.tokenMirrorWhen === "left" ? screenX < 0 : screenX > 0;
    avatar.token.scaling.x = mirrored ? -1 : 1;
  }
  const frontAngle = avatar.tokenFrontSide === "bottom" ? Math.PI / 2
    : avatar.tokenFrontSide === "left" ? Math.PI : 0;
  avatar.token.rotation.z = Math.atan2(-screenY, screenX) + frontAngle + (mirrored ? Math.PI : 0);
}

function showNotice(text: string): void {
  notice.hidden = false;
  notice.textContent = text;
  if (messageTimer) clearTimeout(messageTimer);
  messageTimer = setTimeout(() => {
    notice.textContent = "";
    notice.hidden = true;
  }, 6000);
}

function addBattleLog(text: string): void {
  if (role !== "admin") return;
  const entry = document.createElement("div");
  entry.textContent = text;
  battleHistoryList.append(entry);
  while (battleHistoryList.childElementCount > 5) battleHistoryList.firstElementChild?.remove();
  battleHistory.hidden = false;
}

function createCandyCaneMesh(id: string): TransformNode {
  const root = new TransformNode(id, scene);
  const points = [
    [0, 0.25], [0, 0.15], [0, 0.05], [0, -0.05], [0, -0.15],
    [-0.04, -0.24], [-0.14, -0.27], [-0.23, -0.22], [-0.25, -0.12],
  ];
  points.forEach(([x, z], index) => {
    const segment = MeshBuilder.CreateSphere(`${id}-${index}`, { diameter: 0.14, segments: 6 }, scene);
    segment.parent = root;
    segment.position.set(x!, 0, z!);
    segment.material = index % 2 === 0 ? candyRed : candyWhite;
  });
  return root;
}

function animateBattleResults(battles: Battle[], previousTargets: Map<string, Vector3>): void {
  const now = performance.now();
  for (const battle of battles) {
    if (battle.phase !== "result" || !battle.lastActions) continue;
    const key = `${battle.id}:${battle.round}`;
    if (animatedBattleResults.has(key)) continue;
    animatedBattleResults.add(key);
    if (animatedBattleResults.size > 200) animatedBattleResults.delete(animatedBattleResults.values().next().value!);

    const ids = [battle.first, battle.second] as const;
    const positions = ids.map((id) => previousTargets.get(id) ?? avatars.get(id)?.target ?? Vector3.Zero());
    const direction = positions[1]!.subtract(positions[0]!);
    direction.y = 0;
    if (direction.lengthSquared() === 0) direction.set(1, 0, 0);
    direction.normalize();

    battle.lastActions.forEach((action, index) => {
      const avatar = avatars.get(ids[index]!);
      if (!avatar) return;
      if (action === "attack") {
        avatar.motion = {
          kind: "attack",
          startedAt: now,
          direction: direction.scale(index === 0 ? 1 : -1),
        };
      } else if (action === "flee" && (index === 0 ? battle.firstHp : battle.secondHp) > 0) {
        avatar.motion = { kind: "flee", startedAt: now, from: avatar.mesh.position.clone() };
      }
    });

    for (const thiefIndex of [0, 1] as const) {
      const amount = battle.lastSteals?.[thiefIndex] ?? 0;
      const thief = avatars.get(ids[thiefIndex]!);
      const victimPosition = previousTargets.get(ids[thiefIndex === 0 ? 1 : 0]!) ??
        avatars.get(ids[thiefIndex === 0 ? 1 : 0]!)?.target;
      if (!thief || !victimPosition) continue;
      for (let caneIndex = 0; caneIndex < amount; caneIndex++) {
        const id = `battle-cane-${battle.id}-${battle.round}-${thiefIndex}-${caneIndex}`;
        const mesh = createCandyCaneMesh(id);
        const from = new Vector3(victimPosition.x, 0.2, victimPosition.z + caneIndex * 0.12);
        const to = new Vector3(thief.target.x, 0.2, thief.target.z + caneIndex * 0.12);
        mesh.position.copyFrom(from);
        candyTransfers.set(id, { mesh, from, to, startedAt: now + caneIndex * 120 });
      }
    }
  }
}

function createSnowballShadow(id: string): Mesh {
  const shadow = MeshBuilder.CreateDisc(`snowball-shadow-${id}`, { radius: 0.18, tessellation: 16 }, scene);
  shadow.rotation.x = Math.PI / 2;
  shadow.scaling.y = 0.55;
  shadow.position.y = -0.006;
  shadow.material = snowballShadowMaterial;
  return shadow;
}

function updateSnapshot(snapshot: Snapshot): void {
  latest = snapshot;
  const previousTargets = new Map<string, Vector3>();
  for (const [id, avatar] of avatars) previousTargets.set(id, avatar.target.clone());
  // Detach before removing avatars so dropped items are not disposed with their former carrier.
  for (const mesh of itemMeshes.values()) mesh.parent = null;
  const present = new Set(snapshot.entities.map((entity) => entity.id));
  for (const [id, avatar] of avatars) {
    if (!present.has(id)) {
      avatar.label.material?.dispose();
      avatar.labelTexture.dispose();
      avatar.label.dispose();
      avatar.battleIndicator.material?.dispose();
      avatar.battleIndicatorTexture.dispose();
      avatar.battleIndicator.dispose();
      avatar.healingIndicator.dispose();
      avatar.token?.dispose();
      avatar.mesh.dispose();
      avatars.delete(id);
    }
  }
  for (const entity of snapshot.entities) {
    let avatar = avatars.get(entity.id);
    if (!avatar) {
      const mesh = MeshBuilder.CreateSphere(`avatar-${entity.id}`, { diameter: 0.64, segments: 12 }, scene);
      mesh.position.set(entity.x, 0.4, entity.z);
      let token: ReturnType<typeof MeshBuilder.CreatePlane> | null = null;
      const characterToken = characterTokens.get(entity.id);
      if (characterToken) {
        mesh.isVisible = false;
        token = MeshBuilder.CreatePlane(`character-token-${entity.id}`, {
          width: characterToken.width,
          height: characterToken.height,
        }, scene);
        token.billboardMode = Mesh.BILLBOARDMODE_ALL;
        token.parent = mesh;
        token.position.set(0, 0.4, 0);
        token.material = characterToken.material;
      } else {
        let avatarMaterial = avatarMaterials.get(entity.color);
        if (!avatarMaterial) {
          avatarMaterial = material(`avatar-${entity.color}`, entity.color);
          avatarMaterials.set(entity.color, avatarMaterial);
        }
        mesh.material = avatarMaterial;
      }
      const labelTexture = new DynamicTexture(`avatar-name-${entity.id}`, { width: 512, height: 128 }, scene, false);
      labelTexture.hasAlpha = true;
      const context = labelTexture.getContext();
      context.font = "bold 48px system-ui, sans-serif";
      context.lineJoin = "round";
      context.lineWidth = 8;
      context.strokeStyle = "#000000";
      const textWidth = Math.min(context.measureText(entity.name).width, 472);
      const textX = (512 - textWidth) / 2;
      context.strokeText(entity.name, textX, 83, textWidth);
      context.fillStyle = "#ffffff";
      context.fillText(entity.name, textX, 83, textWidth);
      labelTexture.update();
      const labelMaterial = new StandardMaterial(`avatar-name-material-${entity.id}`, scene);
      labelMaterial.diffuseTexture = labelTexture;
      labelMaterial.useAlphaFromDiffuseTexture = true;
      labelMaterial.emissiveColor = Color3.White();
      labelMaterial.disableLighting = true;
      labelMaterial.backFaceCulling = false;
      const label = MeshBuilder.CreatePlane(`avatar-name-${entity.id}`, {
        width: Math.min(2.2, Math.max(0.9, entity.name.length * 0.055 + 0.45)),
        height: 0.36,
      }, scene);
      label.billboardMode = Mesh.BILLBOARDMODE_ALL;
      label.parent = mesh;
      label.position.set(0, token ? 1.9 : 0.82, 0);
      label.material = labelMaterial;
      const battleIndicatorTexture = new DynamicTexture(`battle-indicator-${entity.id}`, { width: 128, height: 128 }, scene, false);
      battleIndicatorTexture.hasAlpha = true;
      const indicatorContext = battleIndicatorTexture.getContext();
      const icon = "⚔";
      indicatorContext.font = 'bold 88px "Segoe UI Symbol", sans-serif';
      indicatorContext.lineJoin = "round";
      indicatorContext.lineWidth = 9;
      indicatorContext.strokeStyle = "#233d36";
      const iconWidth = Math.min(indicatorContext.measureText(icon).width, 112);
      const iconX = (128 - iconWidth) / 2;
      indicatorContext.strokeText(icon, iconX, 102, iconWidth);
      indicatorContext.fillStyle = "#f3bd4d";
      indicatorContext.fillText(icon, iconX, 102, iconWidth);
      battleIndicatorTexture.update();
      const battleIndicatorMaterial = new StandardMaterial(`battle-indicator-material-${entity.id}`, scene);
      battleIndicatorMaterial.diffuseTexture = battleIndicatorTexture;
      battleIndicatorMaterial.useAlphaFromDiffuseTexture = true;
      battleIndicatorMaterial.emissiveColor = Color3.White();
      battleIndicatorMaterial.disableLighting = true;
      battleIndicatorMaterial.backFaceCulling = false;
      const battleIndicator = MeshBuilder.CreatePlane(`battle-indicator-${entity.id}`, { width: 0.42, height: 0.42 }, scene);
      battleIndicator.billboardMode = Mesh.BILLBOARDMODE_ALL;
      battleIndicator.parent = mesh;
      battleIndicator.position.set(0, token ? 2.25 : 1.24, 0);
      battleIndicator.material = battleIndicatorMaterial;
      battleIndicator.isVisible = false;
      const healingIndicator = MeshBuilder.CreatePlane(`healing-${entity.id}`, { width: 0.8, height: 0.4 }, scene);
      healingIndicator.billboardMode = Mesh.BILLBOARDMODE_ALL;
      healingIndicator.parent = mesh;
      healingIndicator.material = healingMaterial;
      healingIndicator.isVisible = false;
      avatar = {
        mesh,
        token,
        tokenFrontSide: characterToken?.frontSide ?? "bottom",
        tokenMirrorWhen: characterToken?.mirrorWhen ?? null,
        label,
        labelTexture,
        battleIndicator,
        battleIndicatorTexture,
        healingIndicator,
        healingEndsAt: 0,
        target: mesh.position.clone(), motion: null,
      };
      avatars.set(entity.id, avatar);
    }
    avatar.target.set(entity.x, 0.4, entity.z);
    avatar.battleIndicator.isVisible = role === "admin" && entity.battleId !== null;
    avatar.healingEndsAt = performance.now() + Math.max(0, entity.healingUntil - snapshot.serverTime);
  }
  const presentItems = new Set(snapshot.items.map((item) => item.id));
  for (const [id, mesh] of itemMeshes) {
    if (!presentItems.has(id)) {
      mesh.dispose();
      itemMeshes.delete(id);
      snowballItemShadows.get(id)?.dispose();
      snowballItemShadows.delete(id);
    }
  }
  for (const item of snapshot.items) {
    let mesh = itemMeshes.get(item.id);
    if (!mesh) {
      if (item.type === "snowball") {
        mesh = MeshBuilder.CreateSphere(`item-${item.id}`, { diameter: 0.3, segments: 12 }, scene);
        mesh.material = snowballMaterial;
        snowballItemShadows.set(item.id, createSnowballShadow(item.id));
      } else {
        const config = itemImageConfigs[item.type];
        const itemMaterial = itemMaterials.get(item.type);
        if (!itemMaterial) throw new Error(`Missing image material for item type "${item.type}".`);
        mesh = MeshBuilder.CreatePlane(`item-${item.id}`, { width: config.width, height: config.height }, scene);
        mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
        mesh.material = itemMaterial;
      }
      itemMeshes.set(item.id, mesh);
    }
    const carrier = item.carrierId ? avatars.get(item.carrierId) : undefined;
    const shadow = snowballItemShadows.get(item.id);
    if (carrier) {
      mesh.parent = carrier.mesh;
      mesh.position.set(0.5, 0.05, 0);
      if (shadow) shadow.isVisible = false;
    } else {
      const height = item.type === "snowball" ? 0.3 : itemImageConfigs[item.type].height;
      mesh.position.set(item.x, item.inFlight ? 0.4 : height / 2, item.z);
      if (shadow) {
        shadow.position.x = item.x;
        shadow.position.z = item.z;
        shadow.isVisible = !item.inFlight;
      }
    }
  }
  safeMesh.position.set(snapshot.safe.x, 0.45, snapshot.safe.z);
  const presentProjectiles = new Set(snapshot.projectiles.map((projectile) => projectile.id));
  for (const [id, mesh] of projectileMeshes) {
    if (!presentProjectiles.has(id)) {
      mesh.dispose();
      projectileMeshes.delete(id);
      projectileShadows.get(id)?.dispose();
      projectileShadows.delete(id);
    }
  }
  for (const projectile of snapshot.projectiles) {
    let mesh = projectileMeshes.get(projectile.id);
    if (!mesh) {
      mesh = MeshBuilder.CreateSphere(projectile.id, { diameter: 0.22, segments: 8 }, scene);
      mesh.material = snowballMaterial;
      projectileMeshes.set(projectile.id, mesh);
      projectileShadows.set(projectile.id, createSnowballShadow(projectile.id));
    }
    mesh.position.set(projectile.x, 0.4, projectile.z);
    const shadow = projectileShadows.get(projectile.id);
    if (shadow) shadow.position.set(projectile.x, -0.006, projectile.z);
  }
  const presentCandy = new Set(snapshot.candyCanes.map((cane) => cane.id));
  for (const [id, mesh] of candyMeshes) {
    if (!presentCandy.has(id)) {
      mesh.dispose();
      candyMeshes.delete(id);
    }
  }
  for (const cane of snapshot.candyCanes) {
    if (candyMeshes.has(cane.id)) continue;
    const root = createCandyCaneMesh(cane.id);
    root.position.set(cane.x, 0.1, cane.z);
    candyMeshes.set(cane.id, root);
  }
  animateBattleResults(snapshot.battles, previousTargets);
  const self = snapshot.entities.find((entity) => entity.id === room?.sessionId);
  const held = snapshot.items.find((item) => item.carrierId === self?.id);
  element("#interact-label").textContent = held?.type === "eggnog" && self && self.health < MAX_HEALTH ? "DRINK" : "INTERACT";
  element("#your-score").textContent = self ? `You: ${self.candyCanes}` : "";
  element("#your-health").textContent = self ? `Health: ${"♥".repeat(self.health)}` : "";
  element("#your-item").textContent = self ? `Item: ${held?.type ?? "none"}` : "";
  const stun = self ? Math.max(0, Math.ceil((self.stunnedUntil - snapshot.serverTime) / 1000)) : 0;
  element("#stunned").textContent = stun ? `Stunned: ${stun}s` : "";
  const immunity = self ? Math.max(0, Math.ceil((self.immuneUntil - snapshot.serverTime) / 1000)) : 0;
  element("#immunity").textContent = immunity ? `Battle immunity: ${immunity}s` : "";
  element("#remaining").textContent = `Remaining: ${snapshot.candyCanes.length}`;
  element("#score-list").textContent = (snapshot.result?.standings ?? snapshot.entities.filter((entity) => entity.kind === "player" || entity.id === "npc"))
    .map((entity) => `${entity.name}: ${entity.candyCanes}`).join("\n");
  resultPanel.hidden = !snapshot.result;
  interactButton.disabled = phase !== "running" || role !== "player" || !!self?.battleId || giftAvailable || stun > 0;
  throwButton.disabled = interactButton.disabled || !held;
  if (snapshot.result) {
    const winners = snapshot.result.standings.filter((entry) => snapshot.result!.winnerIds.includes(entry.id));
    element("#result-title").textContent = `${winners.map((winner) => winner.name).join(" & ")} ${winners.length === 1 ? "wins" : "win"}!`;
    element("#result-scores").textContent = snapshot.result.standings.map((entry) => `${entry.name}: ${entry.candyCanes}`).join("\n");
  }
  updateBattle();
  giftPanel.hidden = !giftAvailable || !!snapshot.result;
  giftButtons.forEach((button) => {
    const choice = button.dataset.gift;
    button.disabled = giftPending || (choice !== "candy" && !snapshot.items.some((item) =>
      item.type === choice && item.carrierId === null && !item.inFlight));
  });
}

function updateRoom(snapshot: RoomSnapshot): void {
  const oldRole = role;
  role = snapshot.role;
  phase = snapshot.phase;
  if (!snapshot.giftAvailable || !giftAvailable) {
    giftPending = false;
    element("#gift-error").textContent = "";
  }
  giftAvailable = snapshot.giftAvailable;
  if (phase !== "running") {
    pendingChoice = null;
    displayedRoll = null;
    movementDirection = null;
  }
  if (oldRole !== role) {
    keys.clear();
    touches.clear();
    resize();
    if (role === "admin") showOverview(camera);
    canvas.classList.toggle("admin-pan-ready", role === "admin");
  }
  joinPanel.hidden = role !== "unjoined";
  waitingPanel.hidden = role !== "waiting";
  element("#waiting-message").textContent = phase === "finished"
    ? "The round is over. You will join the next lobby when a place is available."
    : "The maze is full. You will join when a player leaves.";
  element<HTMLElement>("#admin-guide").hidden = role !== "admin";
  battleHistory.hidden = role !== "admin" || battleHistoryList.childElementCount === 0;
  adminZoomControls.hidden = role !== "admin";
  updateAdminZoomButtons();
  startButton.hidden = role !== "admin" || phase !== "lobby";
  element<HTMLElement>(".controls").hidden = role !== "player";
  element<HTMLElement>(".key-hint").hidden = role !== "player";
  status.textContent = role === "unjoined" ? "JOIN THE GAME"
    : role === "waiting" ? "WAITING"
    : phase === "lobby" ? "WAITING FOR GRYLA"
    : phase === "running" ? "●  GAME IN PROGRESS" : "ROUND OVER";
  element("#next-round").textContent = snapshot.nextLobbyAt === null ? ""
    : `Next lobby in ${Math.max(0, Math.ceil((snapshot.nextLobbyAt - snapshot.game.serverTime) / 1000))}s.`;
  updateSnapshot(snapshot.game);
}

function updateRoll(battle: Battle): void {
  const roll = battle.roll;
  battleRoll.hidden = !roll;
  if (!roll) {
    displayedRoll = null;
    return;
  }
  const key = `${battle.id}:${battle.round}`;
  const angle = 1440 - roll.value * 360;
  if (displayedRoll !== key) {
    displayedRoll = key;
    rollWheel.getAnimations().forEach((animation) => animation.cancel());
    rollLegend.replaceChildren();
    let start = 0;
    const stops: string[] = [];
    roll.segments.forEach((segment, index) => {
      const end = start + segment.probability * 100;
      if (segment.probability > 0) {
        const color = rollColors[index]!;
        stops.push(`${color} ${start}% ${end}%`);
        const entry = document.createElement("div");
        entry.className = "roll-legend-entry";
        const swatch = document.createElement("span");
        swatch.className = "roll-swatch";
        swatch.style.backgroundColor = color;
        const label = document.createElement("span");
        label.textContent = `${segment.label}: ${Math.round(segment.probability * 100)}%`;
        entry.append(swatch, label);
        rollLegend.append(entry);
      }
      start = end;
    });
    rollWheel.style.background = `conic-gradient(${stops.join(", ")})`;
    rollWheel.style.transform = `rotate(${angle}deg)`;
    const duration = Math.max(0, Math.min(ROLL_DURATION_MS - 300, battle.rollEndsAt - latest.serverTime - 150));
    if (battle.phase === "rolling" && duration > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      rollWheel.animate(
        [{ transform: "rotate(0deg)" }, { transform: `rotate(${angle}deg)` }],
        { duration, easing: "cubic-bezier(.15, .7, .15, 1)", fill: "both" },
      );
    }
  }
  if (battle.phase === "result") {
    rollWheel.getAnimations().forEach((animation) => animation.cancel());
    rollOutcome.textContent = `Result: ${roll.segments[roll.landedIndex]!.label}`;
  } else {
    rollOutcome.textContent = "Spinning...";
  }
}

function updateBattle(): void {
  const self = latest.entities.find((entity) => entity.id === room?.sessionId);
  const battle = latest.battles.find((item) => item.id === self?.battleId);
  battlePanel.hidden = !battle || !!latest.result;
  if (!battle || !self || latest.result) return;
  const opponentId = battle.first === self.id ? battle.second : battle.first;
  const opponent = latest.entities.find((entity) => entity.id === opponentId);
  const myHp = battle.first === self.id ? battle.firstHp : battle.secondHp;
  const theirHp = battle.first === self.id ? battle.secondHp : battle.firstHp;
  element("#battle-title").textContent = `You vs. ${opponent?.name ?? "opponent"}`;
  element("#battle-health").textContent = `Your hearts: ${"♥".repeat(myHp)}  ·  Their hearts: ${"♥".repeat(theirHp)}`;
  const ready = battle.first === self.id ? battle.firstReady : battle.secondReady;
  const opponentReady = battle.first === self.id ? battle.secondReady : battle.firstReady;
  const pending = pendingChoice?.battleId === battle.id && pendingChoice.round === battle.round;
  const seconds = Math.max(0, Math.ceil((battle.deadline - latest.serverTime) / 1000));
  element("#battle-timer").textContent = battle.phase === "choosing"
    ? `Round ${battle.round} · ${seconds}s · ${pending ? `${pendingChoice!.action} locked` : ready ? "Choice locked" : "Choose an action"}${opponentReady ? " · Opponent ready" : ""}`
    : battle.phase === "rolling" ? "Rolling..." : `Round ${battle.round} result`;
  updateRoll(battle);
  element("#battle-log").textContent = battle.log;
  battleButtons.forEach((button) => {
    button.disabled = battle.phase !== "choosing" || ready || pending || seconds === 0 ||
      self.stunnedUntil > latest.serverTime;
  });
}

function sendMovement(): void {
  if (!room || role !== "player" || phase !== "running") return;
  let x = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
  let z = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
  for (const direction of touches.values()) {
    x += direction.x;
    z += direction.z;
  }
  const length = Math.hypot(Math.sign(x), Math.sign(z));
  if (length > 0) movementDirection = { x: Math.sign(x) / length, z: Math.sign(z) / length };
  room.send("move", { x: Math.sign(x), z: Math.sign(z) });
}

function currentAim(): { x: number; z: number } | null {
  const self = room && avatars.get(room.sessionId);
  if (mousePosition && self) {
    const bounds = canvas.getBoundingClientRect();
    const position = self.mesh.position.add(new Vector3(0, 0.05, 0));
    mouseDirection = pointerDirection(camera, position, mousePosition.x - bounds.left, mousePosition.y - bounds.top, bounds.width, bounds.height) ?? mouseDirection;
    return mouseDirection ?? movementDirection;
  }
  return movementDirection;
}

function sendThrow(): void {
  const direction = currentAim();
  room?.send("throw", direction ?? undefined);
}

function updateAdminZoomButtons(): void {
  adminZoomButtons.forEach((button) => {
    button.disabled = button.dataset.zoom === "in" ? adminZoom >= 5 : adminZoom <= 1;
  });
}

function changeAdminZoom(zoomIn: boolean): void {
  if (role !== "admin") return;
  adminZoom = Math.min(5, Math.max(1, adminZoom * (zoomIn ? 1.25 : 0.8)));
  updateAdminZoomButtons();
  resize();
}

window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright", "e", "f"].includes(key)) {
    event.preventDefault();
    keys.add(key);
    if (key === "e" && !event.repeat) room?.send("interact");
    if (key === "f" && !event.repeat) sendThrow();
    if (key !== "e" && key !== "f") sendMovement();
  }
});
window.addEventListener("keyup", (event) => {
  const key = event.key.toLowerCase();
  if (keys.delete(key) && key !== "e" && key !== "f") sendMovement();
});
window.addEventListener("blur", () => { keys.clear(); touches.clear(); sendMovement(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { keys.clear(); touches.clear(); sendMovement(); }
});

document.querySelector(".controls")?.addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("selectstart", (event) => {
  if ((event.target as Element | null)?.closest?.(".controls")) event.preventDefault();
});

const dpad = document.querySelector<HTMLElement>(".dpad")!;
const dpadButtons = [...dpad.querySelectorAll<HTMLButtonElement>("button")];
const dpadPointers = new Map<number, HTMLButtonElement>();
function updateDpadPressed(): void {
  const active = new Set(dpadPointers.values());
  dpadButtons.forEach((button) => button.classList.toggle("pressed", active.has(button)));
}
function dpadButtonAt(x: number, y: number): HTMLButtonElement | null {
  return dpadButtons.find((button) => {
    const rect = button.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }) ?? null;
}
function setDpadDirection(pointerId: number, button: HTMLButtonElement): void {
  if (dpadPointers.get(pointerId) === button) return;
  dpadPointers.set(pointerId, button);
  touches.set(pointerId, { x: Number(button.dataset.x), z: Number(button.dataset.z) });
  updateDpadPressed();
  sendMovement();
}
dpad.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (event.pointerType === "touch") mousePosition = null;
  dpad.setPointerCapture(event.pointerId);
  const button = dpadButtonAt(event.clientX, event.clientY);
  if (button) setDpadDirection(event.pointerId, button);
});
// Dragging across arrows switches direction; gaps between buttons keep the last direction.
dpad.addEventListener("pointermove", (event) => {
  if (!dpadPointers.has(event.pointerId) && !dpad.hasPointerCapture(event.pointerId)) return;
  const button = dpadButtonAt(event.clientX, event.clientY);
  if (button) setDpadDirection(event.pointerId, button);
});
const releaseDpad = (event: PointerEvent) => {
  dpadPointers.delete(event.pointerId);
  touches.delete(event.pointerId);
  updateDpadPressed();
  sendMovement();
};
dpad.addEventListener("pointerup", releaseDpad);
dpad.addEventListener("pointercancel", releaseDpad);
dpad.addEventListener("lostpointercapture", releaseDpad);
// Fire on pointerdown so taps register while another finger holds the d-pad;
// click (detail 0) remains for keyboard activation.
interactButton.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || interactButton.disabled) return;
  event.preventDefault();
  room?.send("interact");
});
interactButton.addEventListener("click", (event) => { if (event.detail === 0) room?.send("interact"); });
throwButton.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch") mousePosition = null;
  if (event.button !== 0 || throwButton.disabled) return;
  event.preventDefault();
  sendThrow();
});
throwButton.addEventListener("click", (event) => { if (event.detail === 0) sendThrow(); });
giftButtons.forEach((button) => button.addEventListener("click", () => {
  if (!room || !giftAvailable || giftPending) return;
  giftPending = true;
  room.send("gift-choice", button.dataset.gift);
  giftButtons.forEach((candidate) => { candidate.disabled = true; });
}));
battleButtons.forEach((button) => button.addEventListener("click", () => {
  const self = latest.entities.find((entity) => entity.id === room?.sessionId);
  const battle = latest.battles.find((candidate) => candidate.id === self?.battleId);
  const action = button.dataset.action;
  if (!room || !battle || battle.phase !== "choosing" ||
      (action !== "attack" && action !== "defend" && action !== "steal" && action !== "flee")) return;
  pendingChoice = { battleId: battle.id, round: battle.round, action };
  room.send("battle-choice", { action, round: battle.round });
  updateBattle();
}));
joinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!room) return;
  if (window.matchMedia("(pointer: coarse)").matches && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
  element("#join-error").textContent = "";
  joinButton.disabled = true;
  room.send("join", {
    name: element<HTMLInputElement>("#player-name").value,
    color: element<HTMLInputElement>('input[name="color"]:checked').value,
  });
});
startButton.addEventListener("click", () => room?.send("start"));
adminZoomButtons.forEach((button) => button.addEventListener("click", () => {
  changeAdminZoom(button.dataset.zoom === "in");
}));
canvas.addEventListener("wheel", (event) => {
  if (role !== "admin" || event.deltaY === 0) return;
  event.preventDefault();
  changeAdminZoom(event.deltaY < 0);
}, { passive: false });
canvas.addEventListener("pointerdown", (event) => {
  if (role !== "admin" || event.button !== 0) return;
  event.preventDefault();
  panPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add("admin-panning");
});
canvas.addEventListener("pointermove", (event) => {
  if (!panPointer || panPointer.id !== event.pointerId || role !== "admin") return;
  const deltaX = event.clientX - panPointer.x;
  const deltaY = event.clientY - panPointer.y;
  panPointer.x = event.clientX;
  panPointer.y = event.clientY;
  const bounds = canvas.getBoundingClientRect();
  panOverview(camera, deltaX, deltaY, bounds.width, bounds.height);
});
window.addEventListener("pointermove", (event) => {
  if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
  mousePosition = { x: event.clientX, y: event.clientY };
});
const stopPanning = (event: PointerEvent) => {
  if (panPointer?.id !== event.pointerId) return;
  panPointer = null;
  canvas.classList.remove("admin-panning");
};
canvas.addEventListener("pointerup", stopPanning);
canvas.addEventListener("pointercancel", stopPanning);
canvas.addEventListener("lostpointercapture", stopPanning);
setInterval(sendMovement, 100);

function resize(): void {
  engine.resize();
  const aspect = engine.getRenderWidth() / engine.getRenderHeight();
  resizeCamera(camera, aspect, role === "admin", adminZoom);
}
window.addEventListener("resize", resize);
resize();
engine.runRenderLoop(() => {
  const now = performance.now();
  for (const avatar of avatars.values()) {
    updateCharacterTokenOrientation(avatar);
    const remaining = avatar.healingEndsAt - now;
    avatar.healingIndicator.isVisible = remaining > 0;
    if (remaining > 0) {
      const progress = 1 - Math.min(1, remaining / HEALING_ANIMATION_MS);
      avatar.healingIndicator.position.set(
        0.65,
        avatar.token ? 1.75 + (reducedMotion.matches ? 0.3 : progress * 0.65) : 0.45 + (reducedMotion.matches ? 0.3 : progress * 0.65),
        0,
      );
      avatar.healingIndicator.scaling.setAll(reducedMotion.matches ? 1 : 0.8 + 0.2 * Math.sin(Math.PI * progress));
    }
    const motion = avatar.motion;
    if (!motion) {
      avatar.mesh.position = Vector3.Lerp(avatar.mesh.position, avatar.target, 0.2);
      continue;
    }
    const duration = motion.kind === "attack" ? ATTACK_ANIMATION_MS : FLEE_ANIMATION_MS;
    const progress = Math.min(1, Math.max(0, (now - motion.startedAt) / duration));
    if (motion.kind === "attack") {
      const bump = motion.direction.scale(0.28 * Math.sin(Math.PI * progress));
      avatar.mesh.position.copyFrom(avatar.target.add(bump));
    } else {
      const eased = 1 - (1 - progress) ** 3;
      avatar.mesh.position.copyFrom(Vector3.Lerp(motion.from, avatar.target, eased));
    }
    if (progress >= 1) avatar.motion = null;
  }
  for (const [id, transfer] of candyTransfers) {
    const progress = Math.min(1, Math.max(0, (now - transfer.startedAt) / CANDY_TRANSFER_ANIMATION_MS));
    if (progress >= 1) {
      transfer.mesh.dispose();
      candyTransfers.delete(id);
      continue;
    }
    const position = Vector3.Lerp(transfer.from, transfer.to, progress);
    position.y += Math.sin(Math.PI * progress) * 0.65;
    transfer.mesh.position.copyFrom(position);
  }
  const self = room && avatars.get(room.sessionId);
  if (role === "player" && self) followPlayer(camera, self.mesh.position);
  const held = latest.items.find((item) => item.carrierId === room?.sessionId);
  const heldMesh = held && itemMeshes.get(held.id);
  const aim = currentAim();
  if (heldMesh && aim) heldMesh.position.set(aim.x * 0.5, 0.05, aim.z * 0.5);
  scene.render();
});

async function connect(): Promise<void> {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const serverUrl = import.meta.env.VITE_GAME_SERVER_URL || (import.meta.env.DEV
    ? `${protocol}//${location.hostname}:2567`
    : `${protocol}//${location.host}`);
  try {
    const client = new Client(serverUrl);
    room = await client.join("maze");
    status.textContent = "JOIN THE GAME";
    joinButton.disabled = false;
    room.onMessage("snapshot", (snapshot: RoomSnapshot) => updateRoom(snapshot));
    room.onMessage("join-error", (text: string) => {
      joinButton.disabled = false;
      element("#join-error").textContent = text;
    });
    room.onMessage("notice", (text: string) => {
      if (giftAvailable && giftPending) {
        giftPending = false;
        element("#gift-error").textContent = text;
        updateSnapshot(latest);
      }
      showNotice(text);
    });
    room.onMessage("battle-log", (text: string) => addBattleLog(text));
    room.onMessage("battle-error", (text: string) => {
      pendingChoice = null;
      showNotice(text);
      updateBattle();
    });
    room.onLeave(() => {
      status.textContent = "DISCONNECTED";
      showNotice("Connection lost. Refresh the page to rejoin.");
      room = undefined;
      battlePanel.hidden = true;
      giftPanel.hidden = true;
      joinButton.disabled = true;
      element("#join-error").textContent = "Connection lost. Refresh the page to rejoin.";
      element("#waiting-message").textContent = "Connection lost. Refresh the page to rejoin.";
    });
    room.onError((_code, message) => showNotice(`Connection error: ${message}`));
  } catch (error) {
    status.textContent = "OFFLINE";
    joinButton.disabled = true;
    element("#join-error").textContent = "Could not connect. Check the server and refresh the page.";
    showNotice("Could not connect to the game server. Check that it is running, then refresh.");
    console.error("Could not connect to the game server:", error);
  }
}

void connect();
