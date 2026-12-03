title: Roblox Game Link
updated: 30 November 2026
summary: Connect a Roblox game to a Rex server so Rex can give money, read stats and run actions in your game.
---
## What it does
The Roblox link lets Rex send orders to your game: give or take money, read a player's stats, kick a player, or run actions you define. It works from slash commands (`/roblox-game`), from custom commands in the builder, and from events such as levelling up.

## What you need
- Rex **Ultra** on the server.
- Admin on that server.
- Developer access. Open your profile, tap your profile picture seven times and press **Ask for access**. A Rex owner approves requests.

## How it connects
Roblox games cannot receive calls from outside, so your game checks in with Rex every few seconds and picks up waiting orders. Rex never sends code to your game. You paste a bridge script once, and the script decides what each action does.

## Set up
The [Developer page](/developer) guides you one step at a time with pictures of Roblox Studio. Open **Roblox game linking setup**, then **Start a new project**. The five steps are: about your game, add Rex to your game, tell Rex about it, choose features, and build. Rex AI asks questions based on your game, so a quiz game is never asked about maps. If the AI can't help, the red **!** sends everything you filled in, plus your game's data, to the Rex team.

The short version of the script steps:
1. Open the [Developer page](/developer) and choose your server.
2. Press **Create link**, then copy the bridge script.
3. In Roblox Studio, turn on **Allow HTTP Requests** in Game Settings > Security.
4. Add a Script (not a LocalScript) in ServerScriptService and paste the bridge script. Publish.
5. The page shows **Game online** within a few seconds.

Keep the key private. If it leaks, press **New key** and paste the new script.

## Custom actions
Describe what you want and Rex AI writes a file with the actions and their Luau code. Read the code before saving. If the AI can't do it, run the scanner script in Studio, paste its output with a description, and press **Send request** so the Rex team can add a file. After any change, copy the bridge script again.

## Known limits
- Orders take a few seconds to arrive.
- The game must be running (a live server or a Studio test).
- Money works with leaderstats values unless your file says otherwise.

## Game control room
Every linked game has its own page at `/game?gid=<server id>`, reached from the Developer page. It shows each running game server and the players in it, and lets you control one server or one player at a time: details, stats, give or take money, kick, announce, shut a server down, plus every custom action you added. The page takes its colours from the game's icon. The Style tab lets you change colours and font, or ask Rex AI for a look.

Rex can only do what your game's bridge script knows how to do. The built-in actions cover players, stats and servers. For anything else (spawn an item, change a round, open a door), add an action on the Developer page and it appears in the control room by itself. After updating, copy the bridge script again to get the newest built-in actions. Announcements need a small optional LocalScript shown on the page.

## Stats
The control room's Stats tab shows players now, peak today, average players per day, joins and Robux. Rex samples players once a minute while your script runs. Robux is the price of sales your game saw while the script was running, before Roblox's cut, so it won't match Creator Hub exactly.
