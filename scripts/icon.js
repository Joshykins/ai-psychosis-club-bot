import sharp from 'sharp'

await sharp('avatar.svg', { density: 288 }).resize(512).png().toFile('avatar.png')
