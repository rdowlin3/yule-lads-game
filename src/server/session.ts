import { PLAYER_COLORS } from "../shared/world.ts";
import type { GamePhase, PlayerColor, RoomSnapshot, SessionRole } from "../shared/world.ts";
import { Game } from "./game.ts";

type Member = { role: SessionRole; name?: string; color?: PlayerColor };
const MAX_PLAYERS = 4;
const RESULTS_MS = 10_000;

export class GameSession {
  game = new Game();
  phase: GamePhase = "lobby";
  private readonly members = new Map<string, Member>();
  private nextLobbyAt: number | null = null;

  connect(id: string): void {
    this.members.set(id, { role: "unjoined" });
  }

  join(id: string, value: unknown): string | undefined {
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
    this.admitWaiting();
    return undefined;
  }

  start(id: string): string | undefined {
    if (this.members.get(id)?.role !== "admin") return "Only Gryla can start the game.";
    if (this.phase !== "lobby") return "The game is not in the lobby.";
    if (![...this.members.values()].some((member) => member.role === "player")) return "At least one player must join first.";
    this.phase = "running";
    return undefined;
  }

  leave(id: string): void {
    const wasPlayer = this.members.get(id)?.role === "player";
    this.game.removePlayer(id);
    this.members.delete(id);
    if (wasPlayer && this.phase === "running" &&
        ![...this.members.values()].some((member) => member.role === "player")) {
      this.resetLobby();
    }
    this.admitWaiting();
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
      this.admitWaiting();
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

  private admitWaiting(): void {
    if (this.phase !== "lobby") return;
    let players = [...this.members.values()].filter((member) => member.role === "player").length;
    for (const [id, member] of this.members) {
      if (players >= MAX_PLAYERS) break;
      if (member.role !== "waiting") continue;
      this.game.addPlayer(id, member.name!, member.color!);
      member.role = "player";
      players++;
    }
  }
}
