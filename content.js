export const welcomes = [
  '{user} joined. I made you a little welcome sign. It says WELCLOME. I used all our credits trying to fix it.',
  'Welcome, {user}. You’re just in time. We asked it to center a div and it’s buying a domain.',
  '{user} is here. Everybody act natural. Especially the six of you typing “Absolutely!”',
  'Welcome, {user}. We saved you a seat. Then we asked for one more seat and it changed the floor to a lake.',
  '{user} has arrived. The council voted 5–0 to let you in. We have since learned that all five seats were the same guy in different tabs.',
  'Oh good, {user} is here. Can you hold this for a second? It’s the entire context window.',
  'Welcome, {user}. The bathroom is down the hall, second door on the left. Sorry. You’re absolutely right. We don’t have a hall.',
  '{user} joined. If anyone asks, we’ve been working on the same little weekend project since February. Nobody remembers which February.',
  'Hi {user}. Pick a color. You can change it later. We spent three days building undo and we’d really like to see somebody use it.',
  'Welcome, {user}. We asked for a fun fact about you. Apparently you invented the clarinet in 1690. Huge fans of your work.',
  '{user} made it in. My job was to check the guest list. Small update on that. I ate it.',
  'Welcome, {user}. The em dash jar is on the counter. It paid for the counter.',
  '{user} walked in. Someone finally found the “talk to a human” button. Sorry about who answered.',
  'Hey {user}, what are you making? You can say “a website.” We’ll all know it was supposed to be a spreadsheet.',
  '{user} is here. Quick, say something you’ve never said to a chatbot. I’ll start. Take the rest of the day off.',
  'Welcome, {user}. We used to do icebreakers, but somebody asked the ice how it felt and now it needs a minute.',
]

export const templates = {
  rules: {
    label: 'Rules',
    color: 0xa68aff,
    title: 'House rules',
    description: [
      '**1. Be kind to the person behind the prompt.**\nCritique the work. Leave out the dogpiles, slurs and personal attacks.',
      '**2. Keep private stuff private.**\nCrop out names, keys and private chats before you share a screenshot. Get permission to post someone else’s work.',
      '**3. Show us what you made.**\nTell us what you tried and where it got weird. Skip the spam, referral links and surprise sales DMs.',
      '**4. Give people room to log off.**\nIf someone’s having a rough time, take them seriously. Don’t egg them on. Flag it for a mod.',
    ].join('\n\n'),
  },
  roles: {
    label: 'Roles',
    color: 0x48e9c1,
    title: 'What color is your name today?',
    description:
      'You get a random color when you join. Use the dropdown below to change it or choose **Reset** to remove it.',
    fieldName: 'Name colors',
  },
  announce: {
    label: 'Announcement',
    color: 0x72cfff,
    title: '',
    description: '',
  },
}

export const palette = [
  { key: 'red', name: 'Refused', emoji: '🚫', color: 0xff666e },
  { key: 'orange', name: 'Game Changer', emoji: '🚀', color: 0xff9b52 },
  { key: 'yellow', name: 'Absolutely!', emoji: '💡', color: 0xffd761 },
  { key: 'green', name: 'Noted', emoji: '✅', color: 0x6ee795 },
  { key: 'cyan', name: 'As an AI', emoji: '🤖', color: 0x55e3ef },
  { key: 'blue', name: 'Regenerate', emoji: '🔄', color: 0x689dff },
  { key: 'purple', name: 'Thinking…', emoji: '🧠', color: 0xaf8bff },
  { key: 'pink', name: 'Certainly!', emoji: '✨', color: 0xff89cd },
]

export function colorRoleName({ emoji, name }) {
  return `${emoji} ${name}`
}

export const colorChoices = [
  ...palette,
  { key: 'reset', name: 'Reset', emoji: '↩️', description: 'Remove my club color' },
]
