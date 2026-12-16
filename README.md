# The Yule Maze

A small browser multiplayer prototype: explore a snowy 3D maze together and battle another player or the wandering Maze Keeper when you collide. Babylon.js renders the maze; a Colyseus server owns movement, collision, NPC behavior, and combat.

## Run locally

Requires Node.js 20 or later and npm.

```sh
npm install
npm run dev
```

Open the address printed by Vite (normally `http://localhost:5173`). Open another tab or browser to join the same maze. Up to four players share each room; additional players start a separate room.

Move with **WASD** or arrow keys. On touchscreens use the directional buttons. Orange is you, gold is another player, and purple is the NPC.

Five blue square items appear in random open cells in each maze. Move close to one and press **E** or **Interact** to pick it up. Each player can carry one item; interacting with another swaps it and drops the previous item at your position. Items do not affect battles. When a player disconnects, their item drops at their last position for someone else to collect.

## Battles

Colliding with another player or the Maze Keeper automatically starts a two-character battle. Others cannot join, and both participants receive 15 seconds of immunity when it ends, including after a disconnect. Both choose **Attack**, **Defend**, **Steal**, or **Flee** simultaneously; choices stay hidden until resolved. The Maze Keeper chooses automatically. Each turn allows 30 seconds; if only one character times out, the other's attack or steal succeeds automatically, defend has no effect, and flee escapes. If both time out, nothing happens.

Random exchanges show a wheel with the actual odds and the server's roll; the pointer lands on the resulting outcome. Nonrandom exchanges resolve without a spin.

| Actions | Outcome |
| --- | --- |
| Attack / Attack | One shared 50/50 roll determines who hits. |
| Attack / Defend | Attacker hits with 25% chance; on failure their chance is reduced next turn. |
| Attack / Steal | Attacker hits with 75% chance; the stealer takes up to three candy canes regardless. |
| Attack / Flee | Attacker hits with 40% chance; the fleeing character escapes either way. |
| Defend / Defend | Nothing happens. |
| Defend / Steal | Steal succeeds with 25% chance; on failure the stealer's chance is reduced next turn. |
| Defend / Flee | The fleeing character escapes. |
| Steal / Steal | Both steals cancel out. |
| Steal / Flee | Steal succeeds with 40% chance; the fleeing character escapes either way. |
| Flee / Flee | Both escape. |

A failed attack against defend or steal against defend transfers 25 percentage points of chance from that character to their opponent on the next turn only, bounded between 0% and 100%. For example, their next attack / attack roll becomes 25% versus 75%. A successful attack removes one heart; a steal transfers up to three candy canes. Health persists between battles. At zero hearts, the character drops half their candy canes, rounded up, in nearby reachable open cells and respawns with the rest and full health. Dropped candy canes become collectible after one second.

Twelve red-and-white candy canes are scattered around each maze. Walk over one to collect it automatically, even while carrying a blue item. Players and the Maze Keeper collect and compete independently; the score panel shows everyone's inventory and the number remaining. Characters in battle cannot collect until the battle ends. When the last cane is collected, the round ends immediately, including any ongoing battles. Whoever has the most wins, with tied leaders sharing the win. **Play again** creates a fresh round; players using it separately may enter different rooms. Departed players forfeit their candy canes and are not included in the final standings.

The camera follows your explorer with a fixed orientation and shows only a nearby portion of the maze. Up and down always correspond to up and down on screen, as do left and right.

To try a phone on the same network, open the Vite network address printed in the terminal. The phone must also be able to reach port 2567 on the development computer; local firewall settings may need adjustment. Each player needs a browser tab or device.

## Commands

- `npm run dev`: start the game server and Vite development server.
- `npm run build`: type-check and build the browser client to `dist`.
- `npm test`: run the server game-logic tests.
- `npm start`: start only the game server.

The client defaults to port 2567 on the page's hostname. Set `VITE_GAME_SERVER_URL` at client build time to connect elsewhere, for example `VITE_GAME_SERVER_URL=wss://game.example.com` (use PowerShell's `$env:VITE_GAME_SERVER_URL = '...'` on Windows). HTTPS pages require a secure WebSocket endpoint. Serve the built `dist` separately and configure a reverse proxy for HTTPS/WSS, including Colyseus matchmaking and WebSocket traffic.

## Prototype limitations

This is an in-memory proof of concept, not a production service. There are no accounts, persistence, reconnect recovery, invitations, or production-ready abuse controls. Collisions start battles without a challenge acceptance screen. Closing a tab ends its battle. Use only a trusted network until authentication, rate limiting, deployment security, and additional testing are in place.

The zoomed-in view is visual only: the full maze and entity positions are still available to the client.

Colyseus 0.16 is used for compatibility with Node 20. Its transitive `nanoid` dependency currently has npm audit advisories; evaluate a supported Colyseus upgrade on a newer Node version before public deployment.
