import { canOccupy, MAZE } from "../shared/world.ts";
import type { CandyCane, Entity } from "../shared/world.ts";

type Point = { x: number; z: number };
type Navigation = { targetId: string | null; path: Point[]; nextPlan: number };
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const SPEED = 2.6;
const SANTA_PATROL: Point[] = [
  { x: 31.5, z: 5.5 }, { x: 49.5, z: 7.5 }, { x: 53.5, z: 22.5 },
  { x: 45.5, z: 35.5 }, { x: 52.5, z: 51.5 }, { x: 28.5, z: 53.5 },
  { x: 7.5, z: 49.5 }, { x: 10.5, z: 33.5 }, { x: 8.5, z: 19.5 },
  { x: 9.5, z: 7.5 },
];

function clearLine(from: Point, to: Point, clearance: boolean): boolean {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.ceil(distance / 0.1);
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (to.x - from.x) * i / steps;
    const z = from.z + (to.z - from.z) * i / steps;
    if (clearance ? !canOccupy(x, z) : MAZE[Math.floor(z)]?.[Math.floor(x)] !== ".") return false;
  }
  return true;
}

function route(from: Point, goals: Map<string, Point>): Point[] {
  const startX = Math.floor(from.x);
  const startZ = Math.floor(from.z);
  const start = `${startX},${startZ}`;
  const queue = [{ x: startX, z: startZ }];
  const parents = new Map<string, string | null>([[start, null]]);
  let end: string | undefined;
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i]!;
    const key = `${cell.x},${cell.z}`;
    if (goals.has(key)) {
      end = key;
      break;
    }
    for (const [dx, dz] of DIRECTIONS) {
      const x = cell.x + dx;
      const z = cell.z + dz;
      const next = `${x},${z}`;
      if (MAZE[z]?.[x] === "." && !parents.has(next)) {
        parents.set(next, key);
        queue.push({ x, z });
      }
    }
  }
  if (!end) return [];
  const result: Point[] = [];
  for (let key: string | null = end; key !== null; key = parents.get(key) ?? null) {
    const [x, z] = key.split(",").map(Number);
    result.push({ x: x! + 0.5, z: z! + 0.5 });
  }
  result.reverse();
  if (result.length > 1 && clearLine(from, result[1]!, true)) result.shift();
  result.push(goals.get(end)!);
  return result;
}

export class NpcController {
  private readonly states = new Map<string, Navigation>();
  private readonly random: () => number;
  private santaPatrolIndex = 0;

  constructor(random: () => number) {
    this.random = random;
  }

  update(entities: Map<string, Entity>, candy: Map<string, CandyCane>, offers: Set<string>, cooldowns: Map<string, Map<string, number>>, step: number, now: number): void {
    const players = [...entities.values()].filter((entity) => entity.kind === "player");
    for (const id of ["npc", "santa", "gryla"]) {
      const npc = entities.get(id);
      if (!npc || npc.battleId || npc.stunnedUntil > now) continue;
      let state = this.states.get(id);
      if (!state) {
        state = { targetId: null, path: [], nextPlan: 0 };
        this.states.set(id, state);
      }
      const onCooldown = (player: Entity) => now < (cooldowns.get(id)?.get(player.id) ?? 0);
      const candidates = players.filter((player) => !player.battleId && !offers.has(player.id) && !onCooldown(player));
      const distance = (player: Entity) => Math.hypot(player.x - npc.x, player.z - npc.z);
      let target: Entity | undefined;
      if (id === "gryla") {
        const current = players.find((player) => player.id === state.targetId && !onCooldown(player));
        const nearest = candidates.reduce<Entity | undefined>((best, player) =>
          !best || distance(player) < distance(best) ? player : best, undefined);
        target = current && (!nearest || distance(current) <= distance(nearest)) ? current : nearest;
        if (!current && target && distance(target) > 30) target = undefined;
      } else if (id === "santa") {
        target = candidates.find((player) => player.id === state.targetId) ??
          candidates.filter((player) => clearLine(npc, player, false))
            .reduce<Entity | undefined>((best, player) => !best || distance(player) < distance(best) ? player : best, undefined);
      } else {
        target = candidates.filter((player) =>
          distance(player) <= 15 && clearLine(npc, player, false))
          .reduce<Entity | undefined>((best, player) => !best || distance(player) < distance(best) ? player : best, undefined);
      }
      const targetId = target?.id ?? null;
      if (targetId !== state.targetId) {
        state.targetId = targetId;
        state.path = [];
        state.nextPlan = 0;
      }
      const speed = SPEED * (id === "santa" ? 0.9 : 1.05);
      if (target && clearLine(npc, target, true)) {
        state.path = [];
        this.moveToward(npc, target, speed * step);
        continue;
      }
      if (id === "santa" && !target && state.path.length === 0) {
        const checkpoint = SANTA_PATROL[this.santaPatrolIndex]!;
        if (Math.hypot(npc.x - checkpoint.x, npc.z - checkpoint.z) < 0.001) {
          this.santaPatrolIndex = (this.santaPatrolIndex + 1) % SANTA_PATROL.length;
          state.nextPlan = 0;
        }
      }
      if (now >= state.nextPlan && (target || id === "npc" || state.path.length === 0)) {
        const goals = new Map<string, Point>();
        if (target) goals.set(`${Math.floor(target.x)},${Math.floor(target.z)}`, target);
        else if (id === "npc") {
          for (const cane of candy.values()) goals.set(`${Math.floor(cane.x)},${Math.floor(cane.z)}`, cane);
        } else if (id === "santa") {
          const checkpoint = SANTA_PATROL[this.santaPatrolIndex]!;
          goals.set(`${Math.floor(checkpoint.x)},${Math.floor(checkpoint.z)}`, checkpoint);
        } else {
          const x = Math.floor(npc.x);
          const z = Math.floor(npc.z);
          const options = DIRECTIONS.filter(([dx, dz]) => MAZE[z + dz]?.[x + dx] === ".");
          const direction = options[Math.floor(this.random() * options.length)];
          if (direction) goals.set(`${x + direction[0]},${z + direction[1]}`, { x: x + direction[0] + 0.5, z: z + direction[1] + 0.5 });
        }
        state.path = route(npc, goals);
        if (id === "santa" && state.path.length === 0) throw new Error("Santa cannot reach his destination.");
        state.nextPlan = now + 1000;
      }
      let remaining = speed * step;
      while (remaining > 0 && state.path.length) {
        const point = state.path[0]!;
        const moved = this.moveToward(npc, point, remaining);
        remaining -= moved;
        if (Math.hypot(point.x - npc.x, point.z - npc.z) < 0.001) state.path.shift();
        else break;
      }
    }
  }

  private moveToward(npc: Entity, point: Point, amount: number): number {
    const dx = point.x - npc.x;
    const dz = point.z - npc.z;
    const distance = Math.hypot(dx, dz);
    if (distance === 0) return 0;
    const move = Math.min(amount, distance);
    const x = npc.x + dx / distance * move;
    const z = npc.z + dz / distance * move;
    if (!canOccupy(x, z)) return 0;
    npc.x = x;
    npc.z = z;
    return move;
  }
}
