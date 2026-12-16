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

export type Entity = {
  id: string;
  name: string;
  kind: "player" | "npc";
  x: number;
  z: number;
  battleId: string | null;
  candyCanes: number;
};

export type Battle = {
  id: string;
  first: string;
  second: string;
  firstHp: number;
  secondHp: number;
  turn: string;
  log: string;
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
};

export const INTERACTION_DISTANCE = 1.6;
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
