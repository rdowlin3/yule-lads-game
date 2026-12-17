# The Yule Maze

A browser multiplayer prototype: explore a snowy 60-by-60 3D maze with other players, Santa, Gryla, and the Yule Cat. Babylon.js renders the maze; a Colyseus server owns movement, collision, NPC behavior, and combat.

## Run locally

Requires Node.js 20 or later and npm.

```sh
npm install
npm run dev
```

Open the address printed by Vite (normally `http://localhost:5173`). Open another tab or browser to join the same maze. Each person enters a name and chooses from 12 color swatches. Up to 24 players can be in the maze; additional players wait for a place.

On Windows, Vite keeps its dependency cache under `%LOCALAPPDATA%\yule-lads-game\vite` rather than in the repository to avoid sync-related file locks. Restart the dev server after pulling changes to its Vite configuration.

Enter the exact name **Gryla** to join as an admin. Admins have a zoomed-out view, no character, and can start the game once at least one player has joined. Players wait in the maze until an admin starts the round. New players can join an active round when a place is available; if the maze is full, they enter when a player leaves. Players joining during the results wait for the next lobby.

Move with **WASD** or arrow keys. On touchscreens use the directional buttons. Explorers have their chosen colors; Santa is red, Gryla is brown, and the Yule Cat is purple.
Players and NPCs start in random open locations each lobby.

## Maze characters

- **Yule Cat** seeks candy canes. It chases a visible player within 15 blocks at 105% of player speed, but resumes collecting when the player is out of sight or range. In battle it chooses Steal 60% of the time and Attack 40%.
- **Santa** patrols a fixed loop across the maze until he sees a player, then follows at 90% of player speed, including around corners. After the chase, he resumes toward his next patrol checkpoint. On collision he offers that player five bonus candy canes or an available item from the maze. Choosing an item drops any held item; items held by other players or in flight are unavailable. A player can receive another gift on a new encounter after a 30-second cooldown. The player cannot move or interact while choosing.
- **Gryla** patrols a fixed loop until a player comes within 30 blocks, then pursues at 105% of player speed, even around corners or beyond 30 blocks. She switches targets if another player is closer and resumes her next patrol checkpoint after the chase. Snowballs stun her for three seconds. In battle she chooses Attack 70% of the time and Defend 30%.

The characters do not interact with each other. After a gift is chosen or a battle ends, that NPC ignores the player for 30 seconds; each NPC and player has an independent cooldown. Players and the Yule Cat can collect candy canes; Santa and Gryla cannot. Only players and the Yule Cat appear in the standings. For server efficiency, NPC maze routes are recalculated at most once per second except when a target changes; sight and movement are checked each simulation tick.

Colored square items appear in random open cells: five swords, five shields, five eggnogs, 25 snowballs, and one key. Move close and press **E** or **Interact** to pick one up. Each player carries one item; picking up another swaps it and drops the previous one, except that an injured player holding eggnog drinks it first. Defeat or disconnect drops the held item at the character's position.

Aim with the mouse: your held item moves around your explorer to show the throw direction. Press **F** or **Throw** to throw it. Without a mouse, items follow your most recent movement direction. Swords, shields, eggnog, and the key travel up to three spaces, stopping at walls, and land for someone to pick up. They do not affect characters they pass.

| Item | Color | Effect |
| --- | --- | --- |
| Sword | Red | Adds 10 percentage points to attack hit chances. |
| Shield | Blue | Subtracts 10 percentage points from incoming attack hit chances. |
| Eggnog | Gold | Press **E** or **Interact** while holding it outside battle to drink it and restore full health. It is consumed; at full health it is kept and can be swapped or thrown instead. |
| Key | Purple | Interact near the gray safe to earn 15 bonus candy canes. The key and safe then move to new random open cells. |
| Snowball | White | Travels straight until it hits a wall or another character, stunning that character for three seconds. Throwing consumes it and a replacement spawns in a random open cell. |

Stunned characters cannot move, interact, throw, choose battle actions, or start a new battle until the stun expires. On touchscreens, move in a direction before tapping Throw.

## Battles

Colliding with another player, Gryla, or the Yule Cat automatically starts a two-character battle. Players receive 10 seconds of battle immunity when they enter an active round, or when a round starts if they were already in the lobby. Others cannot join a battle, and both participants receive 15 seconds of immunity when it ends, including after a disconnect. Both choose **Attack**, **Defend**, **Steal**, or **Flee** simultaneously; choices stay hidden until resolved. Gryla and the Yule Cat choose automatically. Each turn allows 30 seconds; if only one character times out, the other's attack or steal succeeds automatically, defend has no effect, and flee escapes. If both time out, nothing happens. Attacks lunge toward opponents, fleeing characters move back up to 2.5 spaces while respecting maze walls, and successful steals animate a candy cane transfer.

Random exchanges show a wheel with the actual odds and the server's roll; the pointer lands on the resulting outcome. Nonrandom exchanges resolve without a spin. Sword and shield effects apply to attacks only, after turn penalties, with odds bounded between 0% and 100%. In Attack / Attack, each side's sword or opposing shield shifts the shared roll toward that side, so exactly one still hits. An attack against a timed-out opponent normally hits automatically, but a shield can reduce that chance.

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

One hundred red-and-white candy canes are scattered around each maze. Walk over one to collect it automatically, even while carrying an item. Players and the Yule Cat collect and compete independently; the score panel shows their scores and the number remaining. Characters in battle cannot collect until the battle ends. Safe and Santa rewards are bonus points and do not change the number of canes remaining on the map. When the last cane is collected, the round ends immediately, including any ongoing battles. Whoever has the most wins, with tied leaders sharing the win. After 10 seconds, a fresh lobby opens automatically; existing players remain and waiting players enter as places become available. An admin must start each round. Departed players forfeit their candy canes and are not included in the final standings.

If every player leaves during a round, it is abandoned and a new lobby opens immediately.

The camera follows your explorer with a fixed orientation and shows only a nearby portion of the maze. Up and down always correspond to up and down on screen, as do left and right.

To try a phone on the same network, open the Vite network address printed in the terminal. The phone must also be able to reach port 2567 on the development computer; local firewall settings may need adjustment. Each player needs a browser tab or device.

## Host on the web

On a Node.js 20+ host, install dependencies (including dev dependencies), build, and start:

```sh
npm install
npm run build
npm start
```

The server serves both the built game and the WebSocket/matchmaking endpoints on `PORT` (default `2567`) and listens on all interfaces. Publish that port on your hosting provider and share the resulting URL. For an HTTPS URL, use a reverse proxy or hosting platform that terminates TLS and forwards both HTTP and WebSocket traffic to the same server. The game automatically uses secure WebSockets when loaded over HTTPS.

Use one server process: its single shared maze and lobby live in memory. Configure the provider's health check to request `/`, and keep the process running while people play. Port forwarding, firewall rules, and a public address or domain may be required when hosting from home; `localhost` is not reachable by other devices. The game does not create a public URL for you.

## Commands

- `npm run dev`: start the game server and Vite development server.
- `npm run build`: type-check and build the browser client to `dist`.
- `npm test`: run the server game-logic tests.
- `npm start`: serve the built client and game server on one port.

In development the client connects to port 2567 on the page's hostname; a built client connects to its own origin. To use a separate game server, set `VITE_GAME_SERVER_URL` at client build time, for example `VITE_GAME_SERVER_URL=wss://game.example.com` (use PowerShell's `$env:VITE_GAME_SERVER_URL = '...'` on Windows). HTTPS pages require a secure WebSocket endpoint.

## Prototype limitations

This is an in-memory proof of concept, not a production service. There are no accounts, persistence, reconnect recovery, invitations, or production-ready abuse controls. **Anyone who enters Gryla can act as admin**, including starting rounds; the name is not authentication. Collisions start battles without a challenge acceptance screen. Closing a tab ends its battle. Sharing a public URL exposes the server to strangers; use only with trusted participants until authentication, rate limiting, deployment security, and additional testing are in place.

The zoomed-in view is visual only: the full maze and entity positions are still available to the client.

Colyseus 0.16 is used for compatibility with Node 20. Its transitive `nanoid` dependency currently has npm audit advisories; evaluate a supported Colyseus upgrade on a newer Node version before public deployment.
