import { PLAYER_COLORS } from "../shared/world.ts";
import type { GamePhase, PlayerColor, RoomSnapshot, SessionRole } from "../shared/world.ts";
import { Game, MAX_PLAYERS } from "./game.ts";

type Member = { role: SessionRole; name?: string; color?: PlayerColor };
const RESULTS_MS = 10_000;
const JOIN_IMMUNITY_MS = 10_000;

export class GameSession {
  game = new Game();
  phase: GamePhase = "lobby";
  private readonly members = new Map<string, Member>();
  private nextLobbyAt: number | null = null;

  connect(id: string): void {
    this.members.set(id, { role: "unjoined" });
  }

  join(id: string, value: unknown, now = Date.now()): string | undefined {
    const member = this.members.get(id);
    if (!member || member.role !== "unjoined") return "You have already joined.";
    if (!value || typeof value !== "object" || !("name" in value) || typeof value.name !== "string") return "Enter a name.";
    const name = value.name.trim();
    if (!name || name.length > 24) return "Name must be between 1 and 24 characters.";
    if (name === "Gryla") {
      this.members.set(id, { role: "admin", name });
      return;
    }
    if (!("color" in value) || !PLAYER_COLORS.some((color) => color === value.color)) return "Choose a character color.";
    const color = PLAYER_COLORS.find((candidate) => candidate === value.color)!;
    this.members.set(id, { role: "waiting", name, color });
    this.admitWaiting(now);
    return undefined;
  }

  start(id: string, now = Date.now()): string | undefined {
    if (this.members.get(id)?.role !== "admin") return "Only Gryla can start the game.";
    if (this.phase !== "lobby") return "The game is not in the lobby.";
    if (![...this.members.values()].some((member) => member.role === "player")) return "At least one player must join first.";
    this.phase = "running";
    for (const [memberId, member] of this.members) {
      if (member.role === "player") this.game.entities.get(memberId)!.immuneUntil = now + JOIN_IMMUNITY_MS;
    }
    return undefined;
  }

  leave(id: string, now = Date.now()): void {
    const wasPlayer = this.members.get(id)?.role === "player";
    this.game.removePlayer(id, now);
    this.members.delete(id);
    if (wasPlayer && this.phase === "running" &&
        ![...this.members.values()].some((member) => member.role === "player")) {
      this.resetLobby();
    }
    this.admitWaiting(now);
  }

  update(dt: number, now: number): void {
    if (this.phase === "running") {
      this.game.update(dt, now);
      if (this.game.result) {
        this.phase = "finished";
        this.nextLobbyAt = now + RESULTS_MS;
      }
    } else if (this.phase === "finished" && this.nextLobbyAt !== null && now >= this.nextLobbyAt) {
      this.resetLobby();
      this.admitWaiting(now);
    }
  }

  snapshot(id: string, now: number): RoomSnapshot {
    return { game: this.game.snapshot(now), phase: this.phase, role: this.members.get(id)?.role ?? "unjoined", nextLobbyAt: this.nextLobbyAt, giftAvailable: this.game.hasGift(id) };
  }

  isAdmin(id: string): boolean {
    return this.members.get(id)?.role === "admin";
  }

  private resetLobby(): void {
    this.game = new Game();
    this.phase = "lobby";
    this.nextLobbyAt = null;
    for (const [id, member] of this.members) {
      if (member.role === "player") this.game.addPlayer(id, member.name!, member.color!);
    }
  }

  private admitWaiting(now: number): void {
    if (this.phase === "finished") return;
    let players = [...this.members.values()].filter((member) => member.role === "player").length;
    for (const [id, member] of this.members) {
      if (players >= MAX_PLAYERS) break;
      if (member.role !== "waiting") continue;
      this.game.addPlayer(id, member.name!, member.color!);
      if (this.phase === "running") this.game.entities.get(id)!.immuneUntil = now + JOIN_IMMUNITY_MS;
      member.role = "player";
      players++;
    }
  }
}
