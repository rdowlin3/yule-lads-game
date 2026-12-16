import { canOccupy, INTERACTION_DISTANCE, MAZE } from "../shared/world.ts";
import type { Battle, Entity, Item, Snapshot } from "../shared/world.ts";

type Input = { x: number; z: number; until: number };
type Notice = { recipients: string[]; text: string };
const MAX_HP = 3;
const SPEED = 2.6;
const ITEM_COUNT = 5;
const PICKUP_DISTANCE = 0.5;
const SPAWNS = [[1.5, 1.5], [2.5, 1.5], [1.5, 2.5], [2.5, 2.5]] as const;

export class Game {
  readonly entities = new Map<string, Entity>();
  readonly battles = new Map<string, Battle>();
  readonly items = new Map<string, Item>();
  private readonly inputs = new Map<string, Input>();
  private readonly notices: Notice[] = [];
  private nextBattle = 1;
  private npcDirection = { x: 0, z: 0 };
  private nextNpcTurn = 0;

  constructor() {
    this.entities.set("npc", {
      id: "npc", name: "Maze Keeper", kind: "npc",
      x: 7.5, z: 7.5, battleId: null,
    });
    const cells = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) => {
      const position = { x: x + 0.5, z: z + 0.5 };
      return cell === "." && !SPAWNS.some(([sx, sz]) => sx === position.x && sz === position.z) &&
        !(position.x === 7.5 && position.z === 7.5) ? [position] : [];
    }));
    if (cells.length < ITEM_COUNT) throw new Error("Not enough open maze cells to place items.");
    for (let i = 0; i < ITEM_COUNT; i++) {
      const [position] = cells.splice(Math.floor(Math.random() * cells.length), 1);
      const id = `item-${i + 1}`;
      this.items.set(id, { id, ...position!, carrierId: null });
    }
  }

  addPlayer(id: string): void {
    const used = new Set([...this.entities.values()]
      .filter((entity) => entity.kind === "player")
      .map((entity) => entity.name));
    const slot = SPAWNS.findIndex((_, i) => !used.has(`Explorer ${i + 1}`));
    if (slot < 0) throw new Error("The maze is full.");
    const [x, z] = SPAWNS[slot]!;
    this.entities.set(id, { id, name: `Explorer ${slot + 1}`, kind: "player", x, z, battleId: null });
  }

  removePlayer(id: string): void {
    const player = this.entities.get(id);
    if (player?.battleId) this.endBattle(player.battleId, `${player.name} left the maze. Battle ended.`);
    if (player) {
      for (const item of this.items.values()) {
        if (item.carrierId === id) {
          item.carrierId = null;
          item.x = player.x;
          item.z = player.z;
        }
      }
    }
    this.entities.delete(id);
    this.inputs.delete(id);
  }

  setInput(id: string, value: unknown, now: number): void {
    const player = this.entities.get(id);
    if (!player || player.kind !== "player" || player.battleId) return;
    if (!value || typeof value !== "object" || !("x" in value) || !("z" in value) ||
        typeof value.x !== "number" || typeof value.z !== "number" ||
        !Number.isFinite(value.x) || !Number.isFinite(value.z)) return;
    const length = Math.hypot(value.x, value.z);
    const scale = length > 1 ? 1 / length : 1;
    this.inputs.set(id, { x: value.x * scale, z: value.z * scale, until: now + 350 });
  }

  update(dt: number, now: number): void {
    const step = Math.min(Math.max(dt, 0), 0.1);
    for (const [id, input] of this.inputs) {
      const player = this.entities.get(id);
      if (player && !player.battleId && input.until >= now) {
        this.move(player, input.x * SPEED * step, input.z * SPEED * step);
      }
    }
    for (const player of this.entities.values()) {
      if (player.kind !== "player" || player.battleId ||
          [...this.items.values()].some((item) => item.carrierId === player.id)) continue;
      const item = [...this.items.values()].find((candidate) =>
        candidate.carrierId === null && Math.hypot(candidate.x - player.x, candidate.z - player.z) <= PICKUP_DISTANCE);
      if (item) {
        item.carrierId = player.id;
        this.notices.push({ recipients: [player.id], text: "You picked up an item! You can carry one at a time." });
      }
    }
    const npc = this.entities.get("npc")!;
    if (!npc.battleId) {
      if (now >= this.nextNpcTurn) {
        const directions = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
        this.npcDirection = directions[Math.floor(Math.random() * directions.length)]!;
        this.nextNpcTurn = now + 1500;
      }
      this.move(npc, this.npcDirection.x * step, this.npcDirection.z * step);
    }
  }

  interact(id: string): void {
    const player = this.entities.get(id);
    if (!player || player.kind !== "player" || player.battleId) return;
    const target = [...this.entities.values()]
      .filter((entity) => entity.id !== id && !entity.battleId)
      .map((entity) => ({ entity, distance: Math.hypot(entity.x - player.x, entity.z - player.z) }))
      .filter(({ entity, distance }) => distance <= INTERACTION_DISTANCE && this.hasLineOfSight(player, entity))
      .sort((a, b) => a.distance - b.distance)[0]?.entity;
    if (!target) {
      this.notices.push({ recipients: [id], text: "No one nearby. Move closer to an explorer or the Maze Keeper." });
      return;
    }
    const battleId = String(this.nextBattle++);
    player.battleId = battleId;
    target.battleId = battleId;
    this.inputs.delete(id);
    this.inputs.delete(target.id);
    this.battles.set(battleId, {
      id: battleId, first: id, second: target.id, firstHp: MAX_HP, secondHp: MAX_HP,
      turn: id, log: `${player.name} challenged ${target.name}!`,
    });
  }

  attack(id: string): void {
    const player = this.entities.get(id);
    const battle = player?.battleId ? this.battles.get(player.battleId) : undefined;
    if (!player || !battle || battle.turn !== id) return;
    const targetId = battle.first === id ? battle.second : battle.first;
    const target = this.entities.get(targetId);
    if (!target) return;
    if (targetId === battle.first) battle.firstHp--;
    else battle.secondHp--;
    battle.log = `${player.name} hit ${target.name}!`;
    if (battle.firstHp <= 0 || battle.secondHp <= 0) {
      this.endBattle(battle.id, `${player.name} wins! Both challengers can explore again.`);
      return;
    }
    battle.turn = targetId;
    if (target.kind === "npc") {
      battle.firstHp--;
      battle.log = `${player.name} hit ${target.name}. ${target.name} hit back!`;
      if (battle.firstHp <= 0) {
        this.endBattle(battle.id, `${target.name} wins! You can try again.`);
      } else {
        battle.turn = id;
      }
    }
  }

  snapshot(): Snapshot {
    return { entities: [...this.entities.values()], battles: [...this.battles.values()], items: [...this.items.values()] };
  }

  takeNotices(): Notice[] {
    return this.notices.splice(0);
  }

  private endBattle(id: string, text: string): void {
    const battle = this.battles.get(id);
    if (!battle) return;
    for (const participant of [battle.first, battle.second]) {
      const entity = this.entities.get(participant);
      if (entity) entity.battleId = null;
    }
    this.battles.delete(id);
    this.notices.push({ recipients: [battle.first, battle.second], text });
  }

  private move(entity: Entity, dx: number, dz: number): void {
    if (canOccupy(entity.x + dx, entity.z)) entity.x += dx;
    if (canOccupy(entity.x, entity.z + dz)) entity.z += dz;
  }

  private hasLineOfSight(a: Entity, b: Entity): boolean {
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(distance / 0.1);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!canOccupy(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
    }
    return true;
  }
}
