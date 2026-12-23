// Only these messages are suitable for a Discord reply. Do not dump SDK
// exceptions (interaction webhook URLs can contain temporary credentials).
export class UserError extends Error {}

export function logError(action, error) {
  console.error(action, error.name, error.code ?? '', error.status ?? '')
}

export function explain(error) {
  if (error instanceof UserError) return error.message
  if ([50001, 50013].includes(error.code)) {
    return 'Discord denied access. Check channel permissions and move my bot role above the color roles.'
  }
  if (error.code === 10008) return 'That message was deleted. Start a new post with /club.'
  return 'I hit a snag. Check the channel or your roles before trying again.'
}
