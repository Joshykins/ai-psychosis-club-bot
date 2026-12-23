import sharp from 'sharp'

await sharp('reroll.svg', { density: 288 }).resize(512).png().toFile('reroll.png')
