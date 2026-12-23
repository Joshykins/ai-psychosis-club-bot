import { readFileSync } from 'node:fs'
import {
  Client,
  Events,
  GatewayIntentBits,
  OAuth2Scopes,
  Partials,
  PermissionFlagsBits as P,
} from 'discord.js'
import { commands, clubHandlers } from './interactions.js'
import { onJoin } from './welcome.js'
import { openStore } from './store.js'
import { logError } from './errors.js'

const clubId = process.env.DISCORD_GUILD_ID?.trim()
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Message, Partials.Reaction],
  allowedMentions: { parse: [] },
})

async function setIcons() {
  const app = await client.application.fetch()
  const image = readFileSync(new URL('./avatar.png', import.meta.url))
  if (!client.user.avatar) await client.user.setAvatar(image)
  if (!app.icon) await app.edit({ icon: image })
}

async function start(token) {
  if (process.env.RAILWAY_SERVICE_ID && process.env.RAILWAY_VOLUME_MOUNT_PATH !== '/data') {
    throw new Error('Mount a persistent Railway volume at /data.')
  }
  const store = openStore(process.env.DATA_DIR ?? '.data')
  store.update({}) // Verify write access before accepting commands.
  console.log(store.created ? 'Created club settings' : 'Loaded existing club settings')
  if (!token) {
    console.log('HalluciNate is unconfigured. Set DISCORD_BOT_TOKEN on this worker to start it.')
    return
  }
  if (!/^\d{17,20}$/.test(clubId ?? '')) {
    console.error('Set DISCORD_GUILD_ID to your Discord server ID.')
    process.exitCode = 1
    return
  }
  const handlers = clubHandlers(store, clubId)
  function register(guild) {
    if (guild.id !== clubId) return
    guild.commands
      .set(commands)
      .then(() => console.log('Club commands registered'))
      .catch((error) => logError('Command registration failed', error))
    handlers
      .setupPicker(guild, process.env.DISCORD_COLOR_CHANNEL_ID?.trim())
      .catch((error) => logError('Color picker setup failed', error))
  }
  client.once(Events.ClientReady, () => {
    console.log('Connected as', client.user.tag)
    const guild = client.guilds.cache.get(clubId)
    if (guild) register(guild)
    else
      console.log(
        'Waiting for installation',
        client.generateInvite({
          scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
          permissions: [
            P.ViewChannel,
            P.SendMessages,
            P.EmbedLinks,
            P.AddReactions,
            P.ReadMessageHistory,
            P.ManageRoles,
          ],
          guild: clubId,
          disableGuildSelect: true,
        }),
      )
    setIcons().catch((error) => logError('Icon setup failed', error))
  })
  client.on(Events.GuildCreate, register)
  client.on(Events.GuildMemberAdd, handlers.joinColor)
  client.on(Events.GuildMemberUpdate, (before, after) => {
    // Assign only after Discord's membership screening, never on a normal role change.
    if (before.pending && after.pending === false) handlers.joinColor(after)
  })
  client.on(Events.GuildMemberAdd, (member) => {
    onJoin(member, store, clubId).catch((error) => logError('Welcome failed', error))
  })
  client.on(Events.InteractionCreate, handlers.interaction)
  client.on(Events.MessageReactionAdd, handlers.reactionAdd)
  client.on(Events.Error, (error) => logError('Discord client error', error))
  client.on(Events.ShardError, (error) => logError('Discord connection error', error))
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => client.destroy())
  await client.login(token)
}

start(process.env.DISCORD_BOT_TOKEN?.trim()).catch(async (error) => {
  logError('Startup failed. Check the token, Server Members Intent and /data volume.', error)
  process.exitCode = 1
  await client.destroy()
})
