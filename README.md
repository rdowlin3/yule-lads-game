# The Yule Maze

A small browser multiplayer prototype: explore a snowy 3D maze together, then challenge another player or the wandering Maze Keeper to a turn-based battle. Babylon.js renders the maze; a Colyseus server owns movement, collision, NPC behavior, and combat.

## Run locally

Requires Node.js 20 or later and npm.

```sh
npm install
npm run dev
```

Open the address printed by Vite (normally `http://localhost:5173`). Open another tab or browser to join the same maze. Up to four players share each room; additional players start a separate room.

Move with **WASD** or arrow keys and press **E** or **Interact** near another character. On touchscreens use the directional buttons and **Interact**. During a battle, press **Attack** on your turn. The first to land three hits wins; after the battle both participants can explore and play again. Orange is you, gold is another player, and purple is the NPC.

Five blue square items appear in random open cells in each maze. Walk over one to pick it up automatically; it follows your character, and each player can carry one at a time. Items do not affect battles. When a player disconnects, their item drops at their last position for someone else to collect.

The camera follows your explorer with a fixed orientation and shows only a nearby portion of the maze. Up and down always correspond to up and down on screen, as do left and right.

To try a phone on the same network, open the Vite network address printed in the terminal. The phone must also be able to reach port 2567 on the development computer; local firewall settings may need adjustment. Each player needs a browser tab or device.

## Commands

- `npm run dev`: start the game server and Vite development server.
- `npm run build`: type-check and build the browser client to `dist`.
- `npm test`: run the server game-logic tests.
- `npm start`: start only the game server.

The client defaults to port 2567 on the page's hostname. Set `VITE_GAME_SERVER_URL` at client build time to connect elsewhere, for example `VITE_GAME_SERVER_URL=wss://game.example.com` (use PowerShell's `$env:VITE_GAME_SERVER_URL = '...'` on Windows). HTTPS pages require a secure WebSocket endpoint. Serve the built `dist` separately and configure a reverse proxy for HTTPS/WSS, including Colyseus matchmaking and WebSocket traffic.

## Prototype limitations

This is an in-memory proof of concept, not a production service. There are no accounts, persistence, reconnect recovery, invitations, or production-ready abuse controls. Battles start immediately when a player interacts with a nearby available character; there is no challenge acceptance screen. Closing a tab ends its battle. Use only a trusted network until authentication, rate limiting, deployment security, and additional testing are in place.

The zoomed-in view is visual only: the full maze and entity positions are still available to the client.

Colyseus 0.16 is used for compatibility with Node 20. Its transitive `nanoid` dependency currently has npm audit advisories; evaluate a supported Colyseus upgrade on a newer Node version before public deployment.
