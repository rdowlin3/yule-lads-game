import { canOccupy, MAZE, PLAYER_COLORS } from "../shared/world.ts";
import type { Battle, BattleAction, CandyCane, Entity, Item, PlayerColor, RoundResult, Snapshot } from "../shared/world.ts";
import { resolveBattleRound } from "./battle.ts";
import type { BattleOutcome } from "./battle.ts";

type Input = { x: number; z: number; until: number };
type Notice = { recipients: string[]; text: string };
const MAX_HP = 3;
const SPEED = 2.6;
const ITEM_COUNT = 5;
const CANDY_CANE_COUNT = 100;
const PICKUP_DISTANCE = 0.5;
const COLLISION_DISTANCE = 0.64;
const IMMUNITY_MS = 15_000;
const TURN_MS = 30_000;
const ROLL_MS = 1_700;
const RESULT_MS = 1_800;
const ACTIONS: BattleAction[] = ["attack", "defend", "steal", "flee"];
const SPAWNS = [[1.5, 1.5], [2.5, 1.5], [1.5, 2.5], [2.5, 2.5]] as const;

type ActiveBattle = Battle & {
  choices: [BattleAction | null, BattleAction | null];
  penalties: [number, number];
  outcome: BattleOutcome | null;
  phaseUntil: number;
};

export class Game {
  readonly entities = new Map<string, Entity>();
  readonly battles = new Map<string, ActiveBattle>();
  readonly items = new Map<string, Item>();
  readonly candyCanes = new Map<string, CandyCane>();
  result: RoundResult | null = null;
  private readonly inputs = new Map<string, Input>();
  private readonly slots = new Map<string, number>();
  private readonly notices: Notice[] = [];
  private readonly droppedCandyAvailableAt = new Map<string, number>();
  private nextBattle = 1;
  private nextDroppedCandy = 1;
  private npcDirection = { x: 0, z: 0 };
  private nextNpcTurn = 0;
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
    this.entities.set("npc", {
      id: "npc", name: "Maze Keeper", kind: "npc", color: "#87679b",
      x: 7.5, z: 7.5, battleId: null, candyCanes: 0, health: MAX_HP, immuneUntil: 0,
    });
    const cells = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) => {
      const position = { x: x + 0.5, z: z + 0.5 };
      return cell === "." && !SPAWNS.some(([sx, sz]) => sx === position.x && sz === position.z) &&
        !(position.x === 7.5 && position.z === 7.5) ? [position] : [];
    }));
    if (cells.length < ITEM_COUNT + CANDY_CANE_COUNT) throw new Error("Not enough open maze cells to place collectibles.");
    for (let i = 0; i < ITEM_COUNT; i++) {
      const [position] = cells.splice(Math.floor(this.random() * cells.length), 1);
      const id = `item-${i + 1}`;
      this.items.set(id, { id, ...position!, carrierId: null });
    }
    for (let i = 0; i < CANDY_CANE_COUNT; i++) {
      const [position] = cells.splice(Math.floor(this.random() * cells.length), 1);
      const id = `candy-${i + 1}`;
      this.candyCanes.set(id, { id, ...position! });
    }
  }

  addPlayer(id: string, name?: string, color?: PlayerColor): void {
    if (this.result) throw new Error("This round has ended.");
    if (this.entities.has(id)) throw new Error("Player already exists.");
    const used = new Set(this.slots.values());
    const slot = SPAWNS.findIndex((_, i) => !used.has(i));
    if (slot < 0) throw new Error("The maze is full.");
    const [x, z] = SPAWNS[slot]!;
    this.slots.set(id, slot);
    this.entities.set(id, { id, name: name ?? `Explorer ${slot + 1}`, color: color ?? PLAYER_COLORS[slot]!, kind: "player", x, z, battleId: null, candyCanes: 0, health: MAX_HP, immuneUntil: 0 });
  }

  removePlayer(id: string, now = Date.now()): void {
    const player = this.entities.get(id);
    if (player?.battleId) this.endBattle(player.battleId, `${player.name} left the maze. Battle ended.`, now);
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
    this.slots.delete(id);
    this.inputs.delete(id);
  }

  setInput(id: string, value: unknown, now: number): void {
    const player = this.entities.get(id);
    if (this.result || !player || player.kind !== "player" || player.battleId) return;
    if (!value || typeof value !== "object" || !("x" in value) || !("z" in value) ||
        typeof value.x !== "number" || typeof value.z !== "number" ||
        !Number.isFinite(value.x) || !Number.isFinite(value.z)) return;
    const length = Math.hypot(value.x, value.z);
    const scale = length > 1 ? 1 / length : 1;
    this.inputs.set(id, { x: value.x * scale, z: value.z * scale, until: now + 350 });
  }

  update(dt: number, now: number): void {
    if (this.result) return;
    this.advanceBattles(now);
    const step = Math.min(Math.max(dt, 0), 0.1);
    for (const [id, input] of this.inputs) {
      const player = this.entities.get(id);
      if (player && !player.battleId && input.until >= now) {
        this.move(player, input.x * SPEED * step, input.z * SPEED * step);
      }
    }
    const npc = this.entities.get("npc")!;
    if (!npc.battleId) {
      if (now >= this.nextNpcTurn) {
        const directions = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
        this.npcDirection = directions[Math.floor(this.random() * directions.length)]!;
        this.nextNpcTurn = now + 1500;
      }
      this.move(npc, this.npcDirection.x * step, this.npcDirection.z * step);
    }
    this.detectCollisions(now);
    for (const entity of this.entities.values()) {
      if (entity.battleId) continue;
      for (const cane of this.candyCanes.values()) {
        if (now < (this.droppedCandyAvailableAt.get(cane.id) ?? 0)) continue;
        if (Math.hypot(cane.x - entity.x, cane.z - entity.z) <= PICKUP_DISTANCE) {
          this.candyCanes.delete(cane.id);
          this.droppedCandyAvailableAt.delete(cane.id);
          entity.candyCanes++;
        }
      }
    }
    if (this.candyCanes.size === 0) this.finishRound();
  }

  interact(id: string): void {
    const player = this.entities.get(id);
    if (this.result || !player || player.kind !== "player" || player.battleId) return;
    const item = [...this.items.values()]
      .filter((candidate) => candidate.carrierId === null)
      .map((candidate) => ({ item: candidate, distance: Math.hypot(candidate.x - player.x, candidate.z - player.z) }))
      .filter((candidate) => candidate.distance <= PICKUP_DISTANCE)
      .sort((a, b) => a.distance - b.distance)[0]?.item;
    if (item) {
      const held = [...this.items.values()].find((candidate) => candidate.carrierId === id);
      if (held) {
        held.carrierId = null;
        held.x = player.x;
        held.z = player.z;
      }
      item.carrierId = id;
      this.notices.push({
        recipients: [id],
        text: held ? "You swapped items and dropped the previous one." : "You picked up an item! You can carry one at a time.",
      });
      return;
    }
    this.notices.push({ recipients: [id], text: "No item nearby. Move closer to a blue square." });
  }

  chooseAction(id: string, action: unknown, round: unknown, now: number): string | undefined {
    const player = this.entities.get(id);
    const battle = player?.battleId ? this.battles.get(player.battleId) : undefined;
    if (this.result || !player || player.kind !== "player" || !battle) return "You are not in an active battle.";
    if (battle.phase !== "choosing" || now >= battle.deadline || round !== battle.round) return "That battle turn has ended.";
    const choice = ACTIONS.find((candidate) => candidate === action);
    if (!choice) return "Invalid battle action.";
    const index = battle.first === id ? 0 : 1;
    if (battle.choices[index]) return "Your choice is already locked in.";
    battle.choices[index] = choice;
    if (index === 0) battle.firstReady = true;
    else battle.secondReady = true;
    return undefined;
  }

  snapshot(now = Date.now()): Snapshot {
    return {
      entities: [...this.entities.values()],
      battles: [...this.battles.values()].map(({ id, first, second, firstHp, secondHp, round, deadline, phase, firstReady, secondReady, log, roll, rollEndsAt }) =>
        ({ id, first, second, firstHp, secondHp, round, deadline, phase, firstReady, secondReady, log, roll, rollEndsAt })),
      items: [...this.items.values()], candyCanes: [...this.candyCanes.values()], result: this.result, serverTime: now,
    };
  }

  takeNotices(): Notice[] {
    return this.notices.splice(0);
  }

  private finishRound(): void {
    const standings = [...this.entities.values()]
      .map(({ id, name, kind, candyCanes }) => ({ id, name, kind, candyCanes }))
      .sort((a, b) => b.candyCanes - a.candyCanes);
    const highScore = standings[0]!.candyCanes;
    this.result = { standings, winnerIds: standings.filter((entry) => entry.candyCanes === highScore).map((entry) => entry.id) };
    this.inputs.clear();
    this.battles.clear();
    for (const entity of this.entities.values()) entity.battleId = null;
  }

  private detectCollisions(now: number): void {
    const entities = [...this.entities.values()];
    for (let i = 0; i < entities.length; i++) {
      const first = entities[i]!;
      if (first.battleId || first.immuneUntil > now) continue;
      for (let j = i + 1; j < entities.length; j++) {
        const second = entities[j]!;
        if (second.battleId || second.immuneUntil > now || (first.kind === "npc" && second.kind === "npc")) continue;
        if (Math.hypot(first.x - second.x, first.z - second.z) > COLLISION_DISTANCE) continue;
        const id = String(this.nextBattle++);
        const battle: ActiveBattle = {
          id, first: first.id, second: second.id, firstHp: first.health, secondHp: second.health,
          round: 1, deadline: now + TURN_MS, phase: "choosing", firstReady: false, secondReady: false,
          log: `${first.name} and ${second.name} collided! Choose your action.`, roll: null, rollEndsAt: 0,
          choices: [null, null], penalties: [0, 0], outcome: null, phaseUntil: 0,
        };
        first.battleId = id;
        second.battleId = id;
        this.inputs.delete(first.id);
        this.inputs.delete(second.id);
        this.chooseNpcAction(battle);
        this.battles.set(id, battle);
        break;
      }
    }
  }

  private chooseNpcAction(battle: ActiveBattle): void {
    const index = this.entities.get(battle.first)?.kind === "npc" ? 0
      : this.entities.get(battle.second)?.kind === "npc" ? 1 : null;
    if (index === null) return;
    battle.choices[index] = ACTIONS[Math.floor(this.random() * ACTIONS.length)]!;
    if (index === 0) battle.firstReady = true;
    else battle.secondReady = true;
  }

  private advanceBattles(now: number): void {
    for (const battle of this.battles.values()) {
      const first = this.entities.get(battle.first);
      const second = this.entities.get(battle.second);
      if (!first || !second) continue;
      if (battle.phase === "choosing" && ((battle.firstReady && battle.secondReady) || now >= battle.deadline)) {
        battle.outcome = resolveBattleRound(battle.choices, battle.penalties, [first.name, second.name], this.random);
        if (battle.outcome.roll) {
          battle.roll = battle.outcome.roll;
          battle.phase = "rolling";
          battle.phaseUntil = now + ROLL_MS;
          battle.rollEndsAt = battle.phaseUntil;
          battle.log = "Rolling...";
        } else {
          this.applyOutcome(battle, first, second, now);
        }
      } else if (battle.phase === "rolling" && now >= battle.phaseUntil) {
        this.applyOutcome(battle, first, second, now);
      } else if (battle.phase === "result" && now >= battle.phaseUntil) {
        if (battle.outcome?.flee || battle.firstHp <= 0 || battle.secondHp <= 0) {
          this.endBattle(battle.id, `${battle.log} Battle ended. 15 seconds of immunity.`, now);
        } else {
          battle.round++;
          battle.deadline = now + TURN_MS;
          battle.phase = "choosing";
          battle.choices = [null, null];
          battle.firstReady = false;
          battle.secondReady = false;
          battle.outcome = null;
          battle.roll = null;
          battle.rollEndsAt = 0;
          this.chooseNpcAction(battle);
        }
      }
    }
  }

  private applyOutcome(battle: ActiveBattle, first: Entity, second: Entity, now: number): void {
    const outcome = battle.outcome;
    if (!outcome) throw new Error("Cannot apply a missing battle outcome.");
    const participants = [first, second] as const;
    const transfers: string[] = [];
    for (const index of [0, 1] as const) {
      const thief = participants[index];
      const victim = participants[index === 0 ? 1 : 0];
      const amount = Math.min(outcome.steal[index], victim.candyCanes);
      victim.candyCanes -= amount;
      thief.candyCanes += amount;
      if (outcome.steal[index]) transfers.push(`${thief.name} received ${amount} candy cane${amount === 1 ? "" : "s"}.`);
      participants[index].health = Math.max(0, participants[index].health - outcome.damage[index]);
    }
    battle.firstHp = first.health;
    battle.secondHp = second.health;
    battle.penalties = outcome.penalty;
    const choices = battle.choices.map((choice) => choice ?? "no choice");
    const defeats = participants.filter((entity) => entity.health <= 0)
      .map((entity) => {
        const count = Math.ceil(entity.candyCanes / 2);
        return `${entity.name} was defeated, dropped ${count} candy cane${count === 1 ? "" : "s"}, and respawned.`;
      });
    battle.log = `${first.name}: ${choices[0]}; ${second.name}: ${choices[1]}. ${outcome.log} ${transfers.join(" ")} ${defeats.join(" ")}`.trim();
    for (const entity of participants) {
      if (entity.health <= 0) this.respawn(entity, now);
    }
    battle.phase = "result";
    battle.phaseUntil = now + RESULT_MS;
  }

  private respawn(entity: Entity, now: number): void {
    const dropCount = Math.ceil(entity.candyCanes / 2);
    const occupied = new Set([
      ...[...this.candyCanes.values()].map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`),
      ...[...this.items.values()].filter((item) => item.carrierId === null)
        .map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`),
    ]);
    const start = { x: Math.floor(entity.x), z: Math.floor(entity.z) };
    const queue = [start];
    const visited = new Set([`${start.x},${start.z}`]);
    const positions: { x: number; z: number }[] = [];
    for (let i = 0; i < queue.length && positions.length < dropCount; i++) {
      const cell = queue[i]!;
      if (!occupied.has(`${cell.x},${cell.z}`)) {
        positions.push({ x: cell.x + 0.5, z: cell.z + 0.5 });
      }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const x = cell.x + dx;
        const z = cell.z + dz;
        const key = `${x},${z}`;
        if (MAZE[z]?.[x] === "." && !visited.has(key)) {
          visited.add(key);
          queue.push({ x, z });
        }
      }
    }
    if (positions.length < dropCount) throw new Error("Not enough nearby open cells to drop candy canes.");
    for (const position of positions) {
      const id = `dropped-candy-${this.nextDroppedCandy++}`;
      this.candyCanes.set(id, { id, ...position });
      this.droppedCandyAvailableAt.set(id, now + 1_000);
    }
    entity.candyCanes -= dropCount;
    const cells = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) => {
      const position = { x: x + 0.5, z: z + 0.5 };
      return cell === "." &&
        [...this.entities.values()].every((other) => other.id === entity.id || Math.hypot(other.x - position.x, other.z - position.z) > 1) &&
        [...this.candyCanes.values()].every((cane) => Math.hypot(cane.x - position.x, cane.z - position.z) > PICKUP_DISTANCE)
        ? [position] : [];
    }));
    if (cells.length === 0) throw new Error("No safe cell available for respawn.");
    const position = cells[Math.floor(this.random() * cells.length)]!;
    entity.x = position.x;
    entity.z = position.z;
    entity.health = MAX_HP;
  }

  private endBattle(id: string, text: string, now: number): void {
    const battle = this.battles.get(id);
    if (!battle) return;
    for (const participant of [battle.first, battle.second]) {
      const entity = this.entities.get(participant);
      if (entity) {
        entity.battleId = null;
        entity.immuneUntil = now + IMMUNITY_MS;
        if (entity.health <= 0) this.respawn(entity, now);
      }
    }
    this.battles.delete(id);
    this.notices.push({ recipients: [battle.first, battle.second], text });
  }

  private move(entity: Entity, dx: number, dz: number): void {
    if (canOccupy(entity.x + dx, entity.z)) entity.x += dx;
    if (canOccupy(entity.x, entity.z + dz)) entity.z += dz;
  }

}
