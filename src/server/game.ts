import { canOccupy, HEALING_ANIMATION_MS, MAX_HEALTH, MAZE, PLAYER_COLORS, ROLL_DURATION_MS } from "../shared/world.ts";
import type { Battle, BattleAction, CandyCane, Entity, Item, ItemType, PlayerColor, Projectile, RoundResult, Snapshot } from "../shared/world.ts";
import { resolveBattleRound } from "./battle.ts";
import type { BattleOutcome } from "./battle.ts";
import { NpcController } from "./npc.ts";

type Input = { x: number; z: number; until: number };
type Notice = { recipients: string[]; text: string; channel?: "battle-log" };
const SPEED = 2.6;
const ITEM_TYPES: ItemType[] = [
  ...Array<ItemType>(5).fill("sword"), ...Array<ItemType>(5).fill("shield"),
  ...Array<ItemType>(5).fill("eggnog"), ...Array<ItemType>(25).fill("snowball"), "key",
];
const CANDY_CANE_COUNT = 100;
const PICKUP_DISTANCE = 0.5;
const COLLISION_DISTANCE = 0.64;
const IMMUNITY_MS = 15_000;
const NPC_COOLDOWN_MS = 30_000;
const TURN_MS = 30_000;
const RESULT_MS = 1_800;
const FLEE_DISTANCE = 2.5;
const THROW_SPEED = 7;
const ITEM_THROW_DISTANCE = 3;
const ACTIONS: BattleAction[] = ["attack", "defend", "steal", "flee"];
export const MAX_PLAYERS = 24;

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
  readonly projectiles = new Map<string, Projectile>();
  safe: { x: number; z: number };
  result: RoundResult | null = null;
  private readonly inputs = new Map<string, Input>();
  private readonly directions = new Map<string, { x: number; z: number }>();
  private readonly thrownItems = new Map<string, { dx: number; dz: number; remaining: number }>();
  private readonly slots = new Map<string, number>();
  private readonly notices: Notice[] = [];
  private readonly droppedCandyAvailableAt = new Map<string, number>();
  private nextBattle = 1;
  private nextDroppedCandy = 1;
  private nextProjectile = 1;
  private readonly npcController: NpcController;
  private readonly giftOffers = new Set<string>();
  private readonly npcCooldowns = new Map<string, Map<string, number>>();
  private readonly santaContacts = new Set<string>();
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
    this.npcController = new NpcController();
    const cells = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) =>
      cell === "." ? [{ x: x + 0.5, z: z + 0.5 }] : []));
    if (cells.length < ITEM_TYPES.length + CANDY_CANE_COUNT + MAX_PLAYERS + 4) {
      throw new Error("Not enough open maze cells to place characters and collectibles.");
    }
    const takePosition = () => cells.splice(Math.floor(this.random() * cells.length), 1)[0]!;
    this.entities.set("npc", {
      id: "npc", name: "Yule Cat", kind: "npc", color: "#87679b",
      ...takePosition(), battleId: null, candyCanes: 0, health: MAX_HEALTH, immuneUntil: 0, stunnedUntil: 0, healingUntil: 0,
    });
    this.entities.set("santa", {
      id: "santa", name: "Santa", kind: "npc", color: "#c33b36",
      ...takePosition(), battleId: null, candyCanes: 0, health: MAX_HEALTH, immuneUntil: 0, stunnedUntil: 0, healingUntil: 0,
    });
    this.entities.set("gryla", {
      id: "gryla", name: "Gryla", kind: "npc", color: "#584438",
      ...takePosition(), battleId: null, candyCanes: 0, health: MAX_HEALTH, immuneUntil: 0, stunnedUntil: 0, healingUntil: 0,
    });
    for (let i = 0; i < ITEM_TYPES.length; i++) {
      const [position] = cells.splice(Math.floor(this.random() * cells.length), 1);
      const id = `item-${i + 1}`;
      this.items.set(id, { id, type: ITEM_TYPES[i]!, ...position!, carrierId: null, inFlight: false });
    }
    this.safe = cells.splice(Math.floor(this.random() * cells.length), 1)[0]!;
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
    const slot = Array.from({ length: MAX_PLAYERS }, (_, i) => i).find((i) => !used.has(i));
    if (slot === undefined) throw new Error("The maze is full.");
    const occupied = new Set([
      `${Math.floor(this.safe.x)},${Math.floor(this.safe.z)}`,
      ...[...this.items.values()].filter((item) => item.carrierId === null)
        .map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`),
      ...[...this.candyCanes.values()].map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`),
    ]);
    const cells = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) => {
      const position = { x: x + 0.5, z: z + 0.5 };
      return cell === "." && !occupied.has(`${x},${z}`) &&
        [...this.entities.values()].every((entity) => Math.hypot(entity.x - position.x, entity.z - position.z) > 1)
        ? [position] : [];
    }));
    if (!cells.length) throw new Error("No open cell available for a player.");
    const { x, z } = cells[Math.floor(this.random() * cells.length)]!;
    this.slots.set(id, slot);
    this.entities.set(id, { id, name: name ?? `Explorer ${slot + 1}`, color: color ?? PLAYER_COLORS[slot % PLAYER_COLORS.length]!, kind: "player", x, z, battleId: null, candyCanes: 0, health: MAX_HEALTH, immuneUntil: 0, stunnedUntil: 0, healingUntil: 0 });
  }

  removePlayer(id: string, now = Date.now()): void {
    const player = this.entities.get(id);
    if (player?.battleId) this.endBattle(player.battleId, `${player.name} left the maze. Battle ended.`, now);
    if (player) this.dropItem(player);
    this.entities.delete(id);
    this.slots.delete(id);
    this.inputs.delete(id);
    this.directions.delete(id);
    this.giftOffers.delete(id);
    for (const cooldowns of this.npcCooldowns.values()) cooldowns.delete(id);
    this.santaContacts.delete(id);
  }

  setInput(id: string, value: unknown, now: number): void {
    const player = this.entities.get(id);
    if (this.result || !player || player.kind !== "player" || player.battleId || this.giftOffers.has(id) || player.stunnedUntil > now) return;
    if (!value || typeof value !== "object" || !("x" in value) || !("z" in value) ||
        typeof value.x !== "number" || typeof value.z !== "number" ||
        !Number.isFinite(value.x) || !Number.isFinite(value.z)) return;
    const length = Math.hypot(value.x, value.z);
    const scale = length > 1 ? 1 / length : 1;
    this.inputs.set(id, { x: value.x * scale, z: value.z * scale, until: now + 350 });
    if (length > 0) this.directions.set(id, { x: value.x / length, z: value.z / length });
  }

  update(dt: number, now: number): void {
    if (this.result) return;
    this.advanceBattles(now);
    const step = Math.min(Math.max(dt, 0), 0.1);
    for (const [id, input] of this.inputs) {
      const player = this.entities.get(id);
      if (player && !player.battleId && !this.giftOffers.has(id) && player.stunnedUntil <= now && input.until >= now) {
        this.move(player, input.x * SPEED * step, input.z * SPEED * step);
      }
    }
    this.npcController.update(this.entities, this.candyCanes, this.giftOffers, this.npcCooldowns, step, now);
    this.advanceProjectiles(step, now);
    this.advanceThrownItems(step);
    this.detectCollisions(now);
    for (const entity of this.entities.values()) {
      if (entity.battleId || this.giftOffers.has(entity.id) || entity.id === "santa" || entity.id === "gryla") continue;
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

  interact(id: string, now = Date.now()): void {
    const player = this.entities.get(id);
    if (this.result || !player || player.kind !== "player" || player.battleId || this.giftOffers.has(id) || player.stunnedUntil > now) return;
    const held = this.heldItem(id);
    if (held?.type === "eggnog" && player.health < MAX_HEALTH) {
      player.health = MAX_HEALTH;
      player.healingUntil = now + HEALING_ANIMATION_MS;
      this.items.delete(held.id);
      this.notices.push({ recipients: [id], text: "You drank the eggnog and restored your health!" });
      return;
    }
    if (held?.type === "key" && Math.hypot(this.safe.x - player.x, this.safe.z - player.z) <= PICKUP_DISTANCE) {
      player.candyCanes += 15;
      held.carrierId = null;
      Object.assign(held, this.randomOpenPosition());
      this.safe = this.randomOpenPosition();
      this.notices.push({ recipients: [id], text: "Safe unlocked! You found 15 candy canes. The key and safe moved." });
      return;
    }
    const item = [...this.items.values()]
      .filter((candidate) => candidate.carrierId === null && !candidate.inFlight)
      .map((candidate) => ({ item: candidate, distance: Math.hypot(candidate.x - player.x, candidate.z - player.z) }))
      .filter((candidate) => candidate.distance <= PICKUP_DISTANCE)
      .sort((a, b) => a.distance - b.distance)[0]?.item;
    if (item) {
      if (held) this.dropItem(player);
      item.carrierId = id;
      this.notices.push({
        recipients: [id],
        text: `${held ? `You swapped items and picked up ${item.type}.` : `You picked up ${item.type}! You can carry one item.`}${item.type === "eggnog" ? " Press Interact again to drink it when injured." : ""}`,
      });
      return;
    }
    this.notices.push({ recipients: [id], text: held?.type === "eggnog" ? "Your health is already full." : "No item nearby. Move closer to a colored square." });
  }

  throwItem(id: string, now: number, aim?: unknown): void {
    const player = this.entities.get(id);
    const item = this.heldItem(id);
    if (this.result || !player || player.kind !== "player" || player.battleId || this.giftOffers.has(id) || player.stunnedUntil > now) return;
    if (!item) {
      this.notices.push({ recipients: [id], text: "Pick up an item first." });
      return;
    }
    let direction = this.directions.get(id);
    if (aim !== undefined && aim !== null) {
      if (typeof aim !== "object" || !("x" in aim) || !("z" in aim) ||
          typeof aim.x !== "number" || typeof aim.z !== "number" ||
          !Number.isFinite(aim.x) || !Number.isFinite(aim.z)) {
        this.notices.push({ recipients: [id], text: "Invalid throw direction." });
        return;
      }
      const max = Math.max(Math.abs(aim.x), Math.abs(aim.z));
      if (max === 0) {
        this.notices.push({ recipients: [id], text: "Invalid throw direction." });
        return;
      }
      const x = aim.x / max;
      const z = aim.z / max;
      const length = Math.hypot(x, z);
      direction = { x: x / length, z: z / length };
    }
    if (!direction) {
      this.notices.push({ recipients: [id], text: "Aim with the mouse or move in a direction before throwing." });
      return;
    }
    if (item.type === "snowball") {
      const projectileId = `snowball-${this.nextProjectile++}`;
      this.projectiles.set(projectileId, { id: projectileId, ownerId: id, x: player.x, z: player.z, dx: direction.x, dz: direction.z });
      item.carrierId = null;
      Object.assign(item, this.randomOpenPosition());
    } else {
      this.dropItem(player);
      item.inFlight = true;
      this.thrownItems.set(item.id, { dx: direction.x, dz: direction.z, remaining: ITEM_THROW_DISTANCE });
    }
  }

  chooseAction(id: string, action: unknown, round: unknown, now: number): string | undefined {
    const player = this.entities.get(id);
    const battle = player?.battleId ? this.battles.get(player.battleId) : undefined;
    if (this.result || !player || player.kind !== "player" || !battle) return "You are not in an active battle.";
    if (battle.phase !== "choosing" || now >= battle.deadline || round !== battle.round) return "That battle turn has ended.";
    if (player.stunnedUntil > now) return "You are stunned.";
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
      battles: [...this.battles.values()].map(({ id, first, second, firstHp, secondHp, round, deadline, phase, firstReady, secondReady, lastActions, lastSteals, log, roll, rollEndsAt }) =>
        ({ id, first, second, firstHp, secondHp, round, deadline, phase, firstReady, secondReady, lastActions, lastSteals, log, roll, rollEndsAt })),
      items: [...this.items.values()], safe: this.safe, projectiles: [...this.projectiles.values()],
      candyCanes: [...this.candyCanes.values()], result: this.result, serverTime: now,
    };
  }

  hasGift(id: string): boolean {
    return this.giftOffers.has(id);
  }

  chooseGift(id: string, choice: unknown, now = Date.now()): string | undefined {
    const player = this.entities.get(id);
    if (this.result || !player || player.kind !== "player" || !this.giftOffers.has(id)) return "No Santa gift is available.";
    if (choice === "candy") {
      player.candyCanes += 5;
    } else {
      const item = [...this.items.values()].find((candidate) =>
        candidate.type === choice && candidate.carrierId === null && !candidate.inFlight);
      if (!item) return "That item is not available in the maze. Choose another gift.";
      this.dropItem(player);
      item.carrierId = id;
    }
    this.giftOffers.delete(id);
    this.startNpcCooldown("santa", id, now);
    this.notices.push({ recipients: [id], text: choice === "candy" ? "Santa gave you 5 candy canes!" : `Santa gave you ${String(choice)}!` });
    return undefined;
  }

  takeNotices(): Notice[] {
    return this.notices.splice(0);
  }

  private finishRound(): void {
    const standings = [...this.entities.values()].filter((entity) => entity.kind === "player" || entity.id === "npc")
      .map(({ id, name, kind, candyCanes }) => ({ id, name, kind, candyCanes }))
      .sort((a, b) => b.candyCanes - a.candyCanes);
    const highScore = standings[0]!.candyCanes;
    this.result = { standings, winnerIds: standings.filter((entry) => entry.candyCanes === highScore).map((entry) => entry.id) };
    this.inputs.clear();
    this.giftOffers.clear();
    this.battles.clear();
    for (const entity of this.entities.values()) entity.battleId = null;
  }

  private detectCollisions(now: number): void {
    const entities = [...this.entities.values()];
    const santa = this.entities.get("santa")!;
    for (const id of this.santaContacts) {
      const player = this.entities.get(id);
      if (!player || Math.hypot(player.x - santa.x, player.z - santa.z) > COLLISION_DISTANCE) this.santaContacts.delete(id);
    }
    for (let i = 0; i < entities.length; i++) {
      const first = entities[i]!;
      if (first.battleId || this.giftOffers.has(first.id) || first.stunnedUntil > now) continue;
      for (let j = i + 1; j < entities.length; j++) {
        const second = entities[j]!;
        if (second.battleId || this.giftOffers.has(second.id) || second.stunnedUntil > now || (first.kind === "npc" && second.kind === "npc")) continue;
        if (Math.hypot(first.x - second.x, first.z - second.z) > COLLISION_DISTANCE) continue;
        const player = first.kind === "player" ? first : second.kind === "player" ? second : undefined;
        if (first.id === "santa" || second.id === "santa") {
          if (player && !this.santaContacts.has(player.id)) {
            this.santaContacts.add(player.id);
            if (this.isNpcIgnoring("santa", player.id, now)) continue;
            this.giftOffers.add(player.id);
            this.inputs.delete(player.id);
          }
          continue;
        }
        const npc = first.kind === "npc" ? first : second.kind === "npc" ? second : undefined;
        if (npc && player && this.isNpcIgnoring(npc.id, player.id, now)) continue;
        if (first.immuneUntil > now || second.immuneUntil > now) continue;
        const id = String(this.nextBattle++);
        const battle: ActiveBattle = {
          id, first: first.id, second: second.id, firstHp: first.health, secondHp: second.health,
          round: 1, deadline: now + TURN_MS, phase: "choosing", firstReady: false, secondReady: false,
          lastActions: null, lastSteals: null,
          log: `${first.name} and ${second.name} collided! Choose your action.`, roll: null, rollEndsAt: 0,
          choices: [null, null], penalties: [0, 0], outcome: null, phaseUntil: 0,
        };
        first.battleId = id;
        second.battleId = id;
        this.inputs.delete(first.id);
        this.inputs.delete(second.id);
        this.chooseNpcAction(battle, now);
        this.battles.set(id, battle);
        break;
      }
    }
  }

  private chooseNpcAction(battle: ActiveBattle, now: number): void {
    const index = this.entities.get(battle.first)?.kind === "npc" ? 0
      : this.entities.get(battle.second)?.kind === "npc" ? 1 : null;
    if (index === null || battle.choices[index]) return;
    const npc = this.entities.get(index === 0 ? battle.first : battle.second)!;
    if (npc.stunnedUntil > now) return;
    battle.choices[index] = npc.id === "gryla"
      ? (this.random() < 0.7 ? "attack" : "defend")
      : (this.random() < 0.6 ? "steal" : "attack");
    if (index === 0) battle.firstReady = true;
    else battle.secondReady = true;
  }

  private advanceBattles(now: number): void {
    for (const battle of this.battles.values()) {
      const first = this.entities.get(battle.first);
      const second = this.entities.get(battle.second);
      if (!first || !second) continue;
      if (battle.phase === "choosing" && now < battle.deadline) this.chooseNpcAction(battle, now);
      if (battle.phase === "choosing" && ((battle.firstReady && battle.secondReady) || now >= battle.deadline)) {
        battle.outcome = resolveBattleRound(battle.choices, battle.penalties, [first.name, second.name], this.random,
          [this.heldItem(first.id)?.type ?? null, this.heldItem(second.id)?.type ?? null]);
        if (battle.outcome.roll) {
          battle.roll = battle.outcome.roll;
          battle.phase = "rolling";
          battle.phaseUntil = now + ROLL_DURATION_MS;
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
          battle.lastActions = null;
          battle.lastSteals = null;
          battle.outcome = null;
          battle.roll = null;
          battle.rollEndsAt = 0;
          this.chooseNpcAction(battle, now);
        }
      }
    }
  }

  private applyOutcome(battle: ActiveBattle, first: Entity, second: Entity, now: number): void {
    const outcome = battle.outcome;
    if (!outcome) throw new Error("Cannot apply a missing battle outcome.");
    const participants = [first, second] as const;
    const transfers: string[] = [];
    const stolen: [number, number] = [0, 0];
    for (const index of [0, 1] as const) {
      const thief = participants[index];
      const victim = participants[index === 0 ? 1 : 0];
      const amount = Math.min(outcome.steal[index], victim.candyCanes);
      stolen[index] = amount;
      victim.candyCanes -= amount;
      thief.candyCanes += amount;
      if (outcome.steal[index]) transfers.push(`${thief.name} received ${amount} candy cane${amount === 1 ? "" : "s"}.`);
      participants[index].health = Math.max(0, participants[index].health - outcome.damage[index]);
    }
    battle.firstHp = first.health;
    battle.secondHp = second.health;
    battle.lastActions = [...battle.choices];
    battle.lastSteals = stolen;
    battle.penalties = outcome.penalty;
    const choices = battle.choices.map((choice) => choice ?? "no choice");
    const defeats = participants.filter((entity) => entity.health <= 0)
      .map((entity) => {
        const count = Math.ceil(entity.candyCanes / 2);
        return `${entity.name} was defeated, dropped ${count} candy cane${count === 1 ? "" : "s"}, and respawned.`;
      });
    battle.log = `${first.name}: ${choices[0]}; ${second.name}: ${choices[1]}. ${outcome.log} ${transfers.join(" ")} ${defeats.join(" ")}`.trim();
    for (const index of [0, 1] as const) {
      if (battle.choices[index] === "flee" && participants[index].health > 0) {
        this.retreat(participants[index], participants[index === 0 ? 1 : 0], index);
      }
    }
    for (const entity of participants) {
      if (entity.health <= 0) this.respawn(entity, now);
    }
    battle.phase = "result";
    battle.phaseUntil = now + RESULT_MS;
  }

  private respawn(entity: Entity, now: number): void {
    this.dropItem(entity);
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
    // Safe bonuses can make a player's score larger than the number of open cells.
    for (let i = 0; positions.length < dropCount; i++) {
      const cell = queue[i % queue.length]!;
      positions.push({ x: cell.x + 0.5, z: cell.z + 0.5 });
    }
    for (const position of positions) {
      const id = `dropped-candy-${this.nextDroppedCandy++}`;
      this.candyCanes.set(id, { id, ...position });
      this.droppedCandyAvailableAt.set(id, now + 1_000);
    }
    entity.candyCanes -= dropCount;
    const available = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) => {
      const position = { x: x + 0.5, z: z + 0.5 };
      return cell === "." &&
        [...this.entities.values()].every((other) => other.id === entity.id || Math.hypot(other.x - position.x, other.z - position.z) > 1)
        ? [position] : [];
    }));
    const empty = available.filter((position) =>
      [...this.candyCanes.values()].every((cane) => Math.hypot(cane.x - position.x, cane.z - position.z) > PICKUP_DISTANCE));
    const cells = empty.length ? empty : available;
    if (cells.length === 0) throw new Error("No safe cell available for respawn.");
    const position = cells[Math.floor(this.random() * cells.length)]!;
    entity.x = position.x;
    entity.z = position.z;
    entity.health = MAX_HEALTH;
    entity.stunnedUntil = 0;
    entity.healingUntil = 0;
  }

  private retreat(entity: Entity, opponent: Entity, index: 0 | 1): void {
    let dx = entity.x - opponent.x;
    let dz = entity.z - opponent.z;
    const length = Math.hypot(dx, dz);
    if (length === 0) {
      dx = index === 0 ? -1 : 1;
      dz = 0;
    } else {
      dx /= length;
      dz /= length;
    }
    const step = 0.1;
    for (let distance = 0; distance < FLEE_DISTANCE; distance += step) {
      const x = entity.x + dx * step;
      const z = entity.z + dz * step;
      if (!canOccupy(x, z) || [...this.entities.values()].some((other) =>
        other.id !== entity.id && other.id !== opponent.id &&
        Math.hypot(other.x - x, other.z - z) < COLLISION_DISTANCE)) break;
      entity.x = x;
      entity.z = z;
    }
  }

  private endBattle(id: string, text: string, now: number): void {
    const battle = this.battles.get(id);
    if (!battle) return;
    const first = this.entities.get(battle.first);
    const second = this.entities.get(battle.second);
    if (first && second && first.kind !== second.kind) {
      const npc = first.kind === "npc" ? first : second;
      const player = first.kind === "player" ? first : second;
      this.startNpcCooldown(npc.id, player.id, now);
    }
    for (const participant of [battle.first, battle.second]) {
      const entity = this.entities.get(participant);
      if (entity) {
        entity.battleId = null;
        entity.immuneUntil = now + IMMUNITY_MS;
        if (entity.health <= 0) this.respawn(entity, now);
      }
    }
    this.battles.delete(id);
    this.notices.push({ recipients: [battle.first, battle.second], text, channel: "battle-log" });
  }

  private startNpcCooldown(npcId: string, playerId: string, now: number): void {
    let cooldowns = this.npcCooldowns.get(npcId);
    if (!cooldowns) {
      cooldowns = new Map();
      this.npcCooldowns.set(npcId, cooldowns);
    }
    cooldowns.set(playerId, now + NPC_COOLDOWN_MS);
  }

  private isNpcIgnoring(npcId: string, playerId: string, now: number): boolean {
    return now < (this.npcCooldowns.get(npcId)?.get(playerId) ?? 0);
  }

  private heldItem(id: string): Item | undefined {
    return [...this.items.values()].find((item) => item.carrierId === id);
  }

  private dropItem(entity: Entity): void {
    const item = this.heldItem(entity.id);
    if (!item) return;
    item.carrierId = null;
    item.x = entity.x;
    item.z = entity.z;
  }

  private randomOpenPosition(): { x: number; z: number } {
    const occupied = new Set([
      `${Math.floor(this.safe.x)},${Math.floor(this.safe.z)}`,
      ...[...this.entities.values()].map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`),
      ...[...this.items.values()].filter((item) => item.carrierId === null)
        .map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`),
    ]);
    const available = MAZE.flatMap((row, z) => [...row].flatMap((cell, x) =>
      cell === "." && !occupied.has(`${x},${z}`) ? [{ x: x + 0.5, z: z + 0.5 }] : []));
    const candyCells = new Set([...this.candyCanes.values()].map(({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`));
    const empty = available.filter(({ x, z }) => !candyCells.has(`${Math.floor(x)},${Math.floor(z)}`));
    const cells = empty.length ? empty : available;
    if (!cells.length) throw new Error("No open cell available for an item or safe.");
    return cells[Math.floor(this.random() * cells.length)]!;
  }

  private advanceProjectiles(step: number, now: number): void {
    for (const projectile of this.projectiles.values()) {
      const distance = step * THROW_SPEED;
      const segments = Math.ceil(distance / 0.05);
      for (let i = 0; i < segments; i++) {
        projectile.x += projectile.dx * distance / segments;
        projectile.z += projectile.dz * distance / segments;
        if (MAZE[Math.floor(projectile.z)]?.[Math.floor(projectile.x)] !== ".") {
          this.projectiles.delete(projectile.id);
          break;
        }
        const target = [...this.entities.values()].find((entity) =>
          entity.id !== projectile.ownerId && Math.hypot(entity.x - projectile.x, entity.z - projectile.z) <= 0.32);
        if (target) {
          target.stunnedUntil = now + 3_000;
          this.inputs.delete(target.id);
          this.projectiles.delete(projectile.id);
          this.notices.push({ recipients: [target.id, projectile.ownerId], text: `${target.name} was stunned for 3 seconds!` });
          break;
        }
      }
    }
  }

  private advanceThrownItems(step: number): void {
    for (const [id, trajectory] of this.thrownItems) {
      const item = this.items.get(id);
      if (!item) throw new Error("Cannot advance a missing thrown item.");
      const distance = Math.min(step * THROW_SPEED, trajectory.remaining);
      const segments = Math.ceil(distance / 0.05);
      for (let i = 0; i < segments; i++) {
        const x = item.x + trajectory.dx * distance / segments;
        const z = item.z + trajectory.dz * distance / segments;
        if (!canOccupy(x, z)) {
          item.inFlight = false;
          this.thrownItems.delete(id);
          break;
        }
        item.x = x;
        item.z = z;
      }
      trajectory.remaining -= distance;
      if (trajectory.remaining <= 0) {
        item.inFlight = false;
        this.thrownItems.delete(id);
      }
    }
  }

  private move(entity: Entity, dx: number, dz: number): void {
    if (canOccupy(entity.x + dx, entity.z)) entity.x += dx;
    if (canOccupy(entity.x, entity.z + dz)) entity.z += dz;
  }

}
