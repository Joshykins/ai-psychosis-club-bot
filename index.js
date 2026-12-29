import { createBot } from './bot.js'
import { openStore } from './store.js'
import { logError } from './errors.js'

const clubId = process.env.DISCORD_GUILD_ID?.trim()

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
  const client = createBot(store, clubId, {
    colorChannelId: process.env.DISCORD_COLOR_CHANNEL_ID?.trim(),
  })
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => client.destroy())
  await client.login(token)
}

start(process.env.DISCORD_BOT_TOKEN?.trim()).catch((error) => {
  logError('Startup failed. Check the token, Server Members Intent and /data volume.', error)
  process.exitCode = 1
})
