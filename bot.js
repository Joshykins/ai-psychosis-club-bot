import { readFileSync } from 'node:fs'
import {
  Client,
  Events,
  GatewayIntentBits,
  OAuth2Scopes,
  PermissionFlagsBits as P,
} from 'discord.js'
import { commands, clubHandlers } from './interactions.js'
import { onJoin } from './welcome.js'
import { logError } from './errors.js'

export const permissions = [
  P.ViewChannel,
  P.SendMessages,
  P.EmbedLinks,
  P.AddReactions,
  P.ReadMessageHistory,
  P.ManageRoles,
]

async function setIcons(client) {
  const app = await client.application.fetch()
  const image = readFileSync(new URL('./avatar.png', import.meta.url))
  if (!client.user.avatar) await client.user.setAvatar(image)
  if (!app.icon) await app.edit({ icon: image })
}

// Tests pass clientOptions to connect the bot to a fake Discord.
export function createBot(store, clubId, { colorChannelId, clientOptions } = {}) {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    allowedMentions: { parse: [] },
    ...clientOptions,
  })
  const handlers = clubHandlers(store, clubId)
  function register(guild) {
    if (guild.id !== clubId) return
    guild.commands
      .set(commands)
      .then(() => console.log('Club commands registered'))
      .catch((error) => logError('Command registration failed', error))
    handlers
      .setupPicker(guild, colorChannelId)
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
          permissions,
          guild: clubId,
          disableGuildSelect: true,
        }),
      )
    setIcons(client).catch((error) => logError('Icon setup failed', error))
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
  client.on(Events.Error, (error) => logError('Discord client error', error))
  client.on(Events.ShardError, (error) => logError('Discord connection error', error))
  return client
}
