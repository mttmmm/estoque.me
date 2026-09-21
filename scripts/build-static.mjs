import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'public');

const staticFiles = [
  'index.html',
  'event-public.html',
  'migrate.html',
  'seed-items.html',
  'app.js',
  'event-board-utils.js',
  'event-costing.js',
  'firebase-config.js',
  'glow-cursor.js',
  'style.css',
  'hero-coffee-bg.jpg',
  'hero-coffee-cutout.jpg',
  'hero-coffee-cutout.png',
  'hero-coffee-cutout.webp',
  'hero-coffee.jpg',
  'hero-video.mp4'
];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

await Promise.all(staticFiles.map(file => cp(join(root, file), join(output, file))));
await cp(join(root, 'fonts'), join(output, 'fonts'), { recursive: true });

console.log(`Static output generated in ${output}`);
