# Atlas FS Aviation ATC Bot

Discord bot for ATC frequency claiming, FIFO controller queues, live dashboards, private next-controller notifications, and automatic release after a five-minute voice disconnect grace period.

## Commands
- `/claim vc:` Claim an available voice channel/frequency or join its queue.
- `/end`: End your active session or leave your waiting queue.
- `/atc-refresh`: Manually refresh dashboards (Manage Server permission).

Only members with the configured Controller role can use `/claim` and `/end`.

## Requirements
- Node.js 20.11+
- Discord application and bot token
- Enable **Server Members Intent** and **Guild Voice States** in the Developer Portal. Guilds intent is also required.
- Invite with `bot` and `applications.commands` scopes.
- Bot permissions: View Channels, Send Messages, Embed Links, Read Message History, **Manage Channels**, and access to the configured voice/text channels. Grant **Set Voice Channel Status** as well.

## Install
1. Clone/download this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in all IDs and the token (or configure these as hosting environment variables).
4. Run `npm run deploy` to register guild slash commands.
5. Run `npm start`.

## Configuration
`DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `CONTROLLER_ROLE_ID`, `QUEUE_CHANNEL_ID`, and `ONLINE_ATC_CHANNEL_ID` are required. `DATABASE_PATH` is optional and defaults to `./data/atlas-atc.json`.

## Behaviour
Each controller can have only one active position or one queue entry. The first controller claims an unoccupied frequency; later controllers join its FIFO queue. When the active controller uses `/end`, or has been outside their assigned voice channel for five minutes, the next person is promoted and receives a DM containing a clickable channel mention.

If DMs are closed, the bot logs the failure; the promoted controller remains assigned. If a controller returns to their assigned voice channel within five minutes, the disconnect timer is cancelled.

Voice status is written as `FREQUENCY - @username`, for example `EICK TWR - @Swizz`. This is plain text in Discord's voice status, not a clickable mention. The queue dashboard and online ATC dashboard update automatically.

Frequencies are registered the first time someone uses `/claim` on their voice channel. Controller assignments and queues persist in a JSON file under `data/`. Back up this folder. This storage is intended for a single bot process on one host.
