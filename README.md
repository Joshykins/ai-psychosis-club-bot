<img src="./avatar.png" width="96" alt="HalluciNate’s crescent and orbit">

# HalluciNate

HalluciNate welcomes new members, runs the name color picker and publishes staff posts in AI Psychosis Club. Everything is operated from Discord. It ignores other servers, bot joins and ordinary chat.

> Welcome, @you. You’re just in time. We asked it to center a div and it’s buying a domain.

## Contribute

Anyone can [fork this repo](https://github.com/Joshykins/ai-psychosis-club-bot/fork) and open a pull request against `main`. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the short version and [AGENTS.md](./AGENTS.md) for coding agent instructions.

Use Node 22.9+ and pnpm 10.14.0. You can run the entire suite without a Discord account, token or live server.

```sh
pnpm install --frozen-lockfile
pnpm test
```

## Connect your own test server

1. Create a dedicated **HalluciNate** app in the [Discord Developer Portal](https://discord.com/developers/applications). On **Bot**, enable **Server Members Intent** and save. Leave the **Interactions Endpoint URL** blank. The worker uses the [Discord gateway](https://docs.discord.com/developers/events/gateway) and never requests Message Content.
2. Set `DISCORD_GUILD_ID` to your server ID and `DISCORD_BOT_TOKEN` to the dedicated bot token. Locally, use a gitignored `.env` file and run `pnpm start`. Use one running process per token. The bot registers its own commands in the selected server and fills in blank app and bot icons.
3. Open the **Waiting for installation** link in the worker logs. Authorize it for your test server. It requests View Channel, Send Messages, Embed Links, Read Message History, Add Reactions and Manage Roles. No Administrator access is needed. Look for **Club commands registered** in the logs.
4. Review channel permissions and the [role order](https://docs.discord.com/developers/topics/permissions). Keep HalluciNate above the color roles and below staff. A member’s highest colored role determines their visible name color.

## Set up the reaction picker

Give HalluciNate **Manage Messages** in `#color-picker` so it can remove a member’s reaction after each pick. It also needs View Channel, Send Messages, Embed Links, Read Message History and Add Reactions there. You can keep the channel read-only for members.

Run `/club roles channel:#color-picker` as a manager, review the embed and publish it. HalluciNate adds one reaction per color plus ↩️ for reset. Tap a reaction to change your name color. The bot removes just your tap and leaves its own reactions available. Removing a reaction yourself never changes your roles. The dropdown and `/color` work with the same palette.

Once the palette exists, new human members get one random color after any membership screening. This works even when welcomes are paused. A member who already has a palette role keeps it. Reset leaves the member without a club color until they pick again or rejoin. Restarting the worker never reshuffles the server.

If you run an older picker, rename its eight existing roles in place to match the emoji and name in [content.js](./content.js). Keep the original role IDs. Remove the old bot reactions and republish with `/club roles` to update the legend, menu and reactions. The worker refuses to assign a role with an unexpected name.

For an unattended first install, set the optional `DISCORD_COLOR_CHANNEL_ID` to a text channel ID in the configured server. On startup HalluciNate publishes the default picker only if there is no saved roles post for that channel. Restarts leave edits and deletions alone. Republish with `/club roles` to repair missing reactions or a deleted post. The bot uses the standard Guild Message Reactions intent and stores no reaction history.

## Try a welcome without a new member

Create a private text channel such as `#bot-test`. Give the bot access to that channel and run `/club test channel:#bot-test` as a server manager. It posts a reusable command guide. Run `/club test` from anywhere to find it again.

- Use **Next intro** or `/club intro` to cycle through all the welcomes. Use `/club intro number:2` to replay a particular one with your avatar and the usual reactions.
- Try **Rules**, **Color picker** and **Announcement** to see sample cards. The test picker is disabled.
- Draft a post in that channel with the editor commands below. **Send test** puts the sample in the test room. It leaves real posts, member roles and the live welcome rotation untouched.

## Live commands

Server managers control posts. The editor opens a private preview after you submit its form. **Edit** reopens the draft, **Discard** drops it and **Publish** or **Save changes** writes the post. Discord Markdown works. Mentions in the embeds do not send notifications.

| Command | Result |
| --- | --- |
| `/club rules` | Review the proposed house rules, edit the wording and publish in the current or selected channel. |
| `/club roles` | Publish or repair the reaction picker. Publishing creates eight cosmetic roles with no permissions. Requires Manage Roles too. |
| `/club announce` | Write a new announcement. Each published announcement gets its own message. |
| `/club welcome` | See a private sample with your avatar and check where welcomes go. |
| `/club welcome channel:#welcome` | Enable automatic welcomes in that channel. Each human join gets a rotating joke, a wave and two reactions. |
| `/club pause` | Stop automatic welcomes. They start off disabled. |
| `/club paint role:@Artists hex:#A68AFF` | Replace an editable role’s color or gradient with a solid color. Requires Manage Roles and the appropriate role position. |
| `/color` | Any member can pick one color or reset. The same menu works on the roles post. |

Use **Apps → Edit club post** on a published message to revise it. Running rules or roles again in the same channel also reopens its last published text. A deleted rules or roles post is recreated on the next publish. If someone deleted a color role, republish the roles post to repair the picker.

HalluciNate remembers the IDs of the roles it creates. Recoloring other roles never makes them available for self-assignment. Keep the palette roles free of server permissions and channel overrides. Changing their names or granting them permissions disables assignment until corrected.

## Run on Railway

Build the [Dockerfile](./Dockerfile) as a worker with one replica and a persistent volume mounted at `/data`. Set the same two variables on the service. No domain or HTTP health check is needed. With no token the worker verifies storage and exits cleanly.

The volume holds `/data/reroll/club.json` with role IDs, published rules and roles text and IDs, the welcome and test channels, guide ID and two intro indexes. Preserve it across deploys. The local equivalent is `.data/club.json`. Discord holds member assignments and announcements.

## Content and artwork

Edit [content.js](./content.js) for welcome lines, palette defaults and new-post templates. Keep palette keys and names stable after setup.

The [avatar](./avatar.png) uses the club’s colors and orbit around a crescent moon. Edit [avatar.svg](./avatar.svg) and run `node scripts/icon.js` to regenerate the PNG.
