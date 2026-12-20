// Laver appens ikon (build/icon.png) af Stef G Art-logoet: logoet i
// papirfarve paa en sort, afrundet firkant i Apples skabelon for Mac-ikoner
// (824 x 824 paa 1024, hjoerneradius 185). electron-builder laver .icns af den.
// Koer: node scripts/lav-ikon.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const rod = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOGO = 600;

export async function lavIkon(ud = join(rod, 'build', 'icon.png')) {
  const svg = readFileSync(join(rod, 'build', 'stefg-art-logo.svg'), 'utf8')
    .replace('<svg ', `<svg width="${LOGO}" height="${LOGO}" `);
  const logo = await sharp(Buffer.from(svg)).png().toBuffer();
  const bund = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">'
    + '<rect x="100" y="100" width="824" height="824" rx="185" ry="185" fill="#000"/></svg>'
  );
  const kant = (1024 - LOGO) / 2;
  await sharp(bund).composite([{ input: logo, left: kant, top: kant }]).png().toFile(ud);
  return ud;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  lavIkon().then((f) => console.log(`ikon: ${f}`));
}
