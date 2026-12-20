import express from 'express';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

// Strict security headers for Studio + Arcade Player
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, service: 'retro-platformer-studio' });
});

app.get('/player', (_req, res) => {
  res.sendFile(resolve(__dirname, 'player.html'));
});

// Serve only public web assets explicitly (never expose server source, rules, or Android build files)
app.get('/', (_req, res) => {
  res.sendFile(resolve(__dirname, 'index.html'));
});
app.get('/index.html', (_req, res) => {
  res.sendFile(resolve(__dirname, 'index.html'));
});
app.get('/player.html', (_req, res) => {
  res.sendFile(resolve(__dirname, 'player.html'));
});
app.get('/styles.css', (_req, res) => {
  res.sendFile(resolve(__dirname, 'styles.css'));
});
app.get('/player.css', (_req, res) => {
  res.sendFile(resolve(__dirname, 'player.css'));
});
app.get('/manifest.json', (_req, res) => {
  res.type('application/manifest+json');
  res.sendFile(resolve(__dirname, 'manifest.json'));
});
app.get('/icon.svg', (_req, res) => {
  res.sendFile(resolve(__dirname, 'icon.svg'));
});
app.get('/firebase-applet-config.json', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(resolve(__dirname, 'firebase-applet-config.json'));
});
app.use('/src', express.static(resolve(__dirname, 'src'), {
  dotfiles: 'deny',
  etag: true,
  maxAge: '5m',
}));

app.use((_req, res) => {
  res.status(404).type('text/plain').send('Not Found');
});

app.listen(PORT, HOST, () => {
  console.log(`Retro Platformer Studio listening on http://localhost:${PORT}`);
});
