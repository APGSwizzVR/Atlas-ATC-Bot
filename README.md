# Atlas FS Aviation ATC Bot

Discord bot for frequency claiming, FIFO queues, the live Atlas FS Network dashboard, private promotion notifications, and automatic release after a five-minute voice disconnect grace period.

## Commands
- /claim vc: Claim an available frequency or join its waiting queue.
- /end: End your active session or leave your waiting queue.
- /atc-refresh: Rescan voice channels and refresh the network display (Manage Server permission).

Only members with the configured Controller role can use /claim and /end.

## Requirements
- Node.js 20.11+
- Enable Server Members Intent and Guild Voice States in the Developer Portal. Guilds intent is also required.
- Invite with bot and applications.commands scopes.
- Bot permissions: View Channels, Send Messages, Embed Links, Read Message History, Manage Channels, and access to configured voice/text channels. Grant Set Voice Channel Status as well.

## Configuration
Required environment variables: DISCORD_TOKEN, CLIENT_ID, GUILD_ID, CONTROLLER_ROLE_ID, and ONLINE_ATC_CHANNEL_ID. DATABASE_PATH is optional and defaults to ./data/atlas-atc.json. QUEUE_CHANNEL_ID is no longer required.

## Dashboard
The bot automatically discovers server voice and stage channels, grouped by their Discord category. Channels with UNICOM in the name are excluded. The dashboard uses a Discord Components V2 container titled Atlas FS Network with accent colour #22194D. All frequencies are displayed, with the controller mention and a queued count when applicable. The separate queue dashboard is removed.

## Behaviour
Each controller can have only one active position or one queue entry. The first controller claims an unoccupied frequency; later controllers join its FIFO queue. The private /claim response displays the user's queue position. When the active controller uses /end, or has been outside their assigned voice channel for five minutes, the next person is promoted and receives a DM with a clickable channel mention.

Voice status is written as FREQUENCY - @username. Controller assignments and queues persist in a JSON file under data/. Back up this folder.