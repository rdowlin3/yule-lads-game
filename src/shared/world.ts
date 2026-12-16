export const MAZE = [
  "###########",
  "#.........#",
  "#..#...#..#",
  "#..#...#..#",
  "#..#......#",
  "#......#..#",
  "#..#...#..#",
  "#..#...#..#",
  "#.........#",
  "###########",
] as const;

export const PLAYER_COLORS = ["#d9825f", "#d9b560", "#4e8d70", "#5289c2"] as const;
export type PlayerColor = typeof PLAYER_COLORS[number];
export type SessionRole = "unjoined" | "admin" | "player" | "waiting";
export type GamePhase = "lobby" | "running" | "finished";

export type Entity = {
  id: string;
  name: string;
  kind: "player" | "npc";
  color: string;
  x: number;
  z: number;
  battleId: string | null;
  candyCanes: number;
  health: number;
  immuneUntil: number;
};

export type BattleAction = "attack" | "defend" | "steal" | "flee";

export type BattleRoll = {
  value: number;
  segments: { label: string; probability: number }[];
  landedIndex: number;
};

export type Battle = {
  id: string;
  first: string;
  second: string;
  firstHp: number;
  secondHp: number;
  round: number;
  deadline: number;
  phase: "choosing" | "rolling" | "result";
  firstReady: boolean;
  secondReady: boolean;
  log: string;
  roll: BattleRoll | null;
  rollEndsAt: number;
};

export type Item = {
  id: string;
  x: number;
  z: number;
  carrierId: string | null;
};

export type CandyCane = {
  id: string;
  x: number;
  z: number;
};

export type Standing = {
  id: string;
  name: string;
  kind: Entity["kind"];
  candyCanes: number;
};

export type RoundResult = {
  standings: Standing[];
  winnerIds: string[];
};

export type Snapshot = {
  entities: Entity[];
  battles: Battle[];
  items: Item[];
  candyCanes: CandyCane[];
  result: RoundResult | null;
  serverTime: number;
};

export type RoomSnapshot = {
  game: Snapshot;
  phase: GamePhase;
  role: SessionRole;
  nextLobbyAt: number | null;
};

export const PLAYER_RADIUS = 0.22;

export function canOccupy(x: number, z: number): boolean {
  for (const dx of [-PLAYER_RADIUS, PLAYER_RADIUS]) {
    for (const dz of [-PLAYER_RADIUS, PLAYER_RADIUS]) {
      const row = MAZE[Math.floor(z + dz)];
      if (!row || row[Math.floor(x + dx)] !== ".") return false;
    }
  }
  return true;
}
