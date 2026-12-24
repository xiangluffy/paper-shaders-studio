import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { FFMPEG_INSTALL_HINTS, resolveMediaTools } from './resolve-ffmpeg.mjs';

const { ffmpeg: ffmpegPath, ffprobe: ffprobePath } = await resolveMediaTools();
if (!ffmpegPath || !ffprobePath) {
  console.error(
    'validate-media requires ffmpeg & ffprobe on PATH (or FFMPEG_PATH / FFPROBE_PATH).'
  );
  console.error('Install hints:', JSON.stringify(FFMPEG_INSTALL_HINTS));
  process.exit(1);
}

const dir = path.resolve('Evidence/validated');
const frameDir = path.join(dir, 'frames');
fs.mkdirSync(frameDir, { recursive: true });

const stats = (data) => {
  let sum = 0, sq = 0, lit = 0, alpha = 255;
  for (let i = 0; i < data.length; i += 4) {
    const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
    sum += v; sq += v * v;
    if (v > 4) lit++;
    alpha = Math.min(alpha, data[i + 3]);
  }
  const n = data.length / 4;
  return { mean: sum / n, std: Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)), lit: lit / n, alphaMin: alpha };
};
const diff = (a, b) => {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (i % 4 !== 3) d += Math.abs(a[i] - b[i]);
  return d / (a.length * 0.75);
};

const result = { generated: new Date().toISOString(), files: [] };
for (const filename of fs.readdirSync(dir).filter((n) => /\.(png|mp4|webm)$/.test(n) && n.startsWith('deskcanvas'))) {
  const file = path.join(dir, filename);
  if (filename.endsWith('.png')) {
    const im = PNG.sync.read(fs.readFileSync(file));
    const st = stats(im.data);
    result.files.push({
      filename, kind: 'png', width: im.width, height: im.height,
      bytes: fs.statSync(file).size, ...st,
      pass: im.width === 3840 && im.height === 2160 && st.mean > 0.1 && st.std > 0.1 && st.alphaMin === 255,
    });
    continue;
  }
  const metadata = JSON.parse(execFileSync(ffprobePath, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }));
  const video = metadata.streams.find((s) => s.codec_type === 'video');
  let duration = Number(metadata.format.duration ?? video.duration);
  let durationMethod = 'container metadata';
  if (!Number.isFinite(duration)) {
    const packets = JSON.parse(execFileSync(ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_entries', 'packet=pts_time,duration_time', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })).packets;
    duration = Math.max(...packets.map((p) => Number(p.pts_time) + Number(p.duration_time || 1 / 60)));
    durationMethod = 'last video packet PTS + packet duration';
  }
  execFileSync(ffmpegPath, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
  const decodedFrames = JSON.parse(execFileSync(ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })).frames;
  const pts = decodedFrames.map((f) => Number(f.best_effort_timestamp_time)).filter(Number.isFinite);
  const times = [pts[0], pts[1], pts[Math.floor(pts.length / 2)], pts.at(-2), pts.at(-1)].map((n) => Math.max(0, n - 0.0005));
  const frames = times.map((time, index) => {
    const output = path.join(frameDir, `${filename}-${index}.png`);
    fs.rmSync(output, { force: true });
    execFileSync(ffmpegPath, ['-v', 'error', '-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-vf', 'scale=320:180', '-pix_fmt', 'rgba', output], { stdio: ['ignore', 'pipe', 'pipe'] });
    const im = PNG.sync.read(fs.readFileSync(output));
    return { time, file: path.relative(dir, output), stats: stats(im.data), data: im.data };
  });
  const seam = diff(frames[0].data, frames.at(-1).data);
  const adjacentStart = diff(frames[0].data, frames[1].data);
  const adjacentEnd = diff(frames.at(-2).data, frames.at(-1).data);
  const movement = diff(frames[0].data, frames[2].data);
  const seamLimit = Math.max(2, Math.max(adjacentStart, adjacentEnd) * 2.1);
  const seamContinuous = seam <= seamLimit;
  const durationMatch = filename.match(/-(\d+(?:\.\d+)?)s\./);
  const expected = durationMatch ? Number(durationMatch[1]) : NaN;
  result.files.push({
    filename, kind: 'video', bytes: fs.statSync(file).size, container: metadata.format.format_name,
    codec: video.codec_name, mime: filename.endsWith('mp4') ? 'video/mp4' : 'video/webm',
    width: video.width, height: video.height, duration, durationMethod, fps: video.avg_frame_rate,
    audioTracks: metadata.streams.filter((s) => s.codec_type === 'audio').length,
    fullyDecoded: true, decodedFrameCount: pts.length, frames: frames.map(({ data: _d, ...f }) => f),
    seam, seamLimit, seamContinuous, adjacentStart, adjacentEnd, movement,
    pass: Number.isFinite(expected) && seamContinuous && Math.abs(duration - expected) < 0.4 && frames.every((f) => f.stats.mean > 0.1 && f.stats.std > 0.1) && movement > 0.1,
  });
}

const movies = result.files.filter((f) => f.kind === 'video');
if (movies.length > 0) {
  const contact = new PNG({ width: 960, height: movies.length * 180 });
  movies.forEach((movie, row) =>
    [movie.frames[0], movie.frames[2], movie.frames[4]].forEach((frame, col) => {
      const im = PNG.sync.read(fs.readFileSync(path.join(dir, frame.file)));
      for (let y = 0; y < 180; y++) {
        im.data.copy(contact.data, ((row * 180 + y) * 960 + col * 320) * 4, y * 320 * 4, (y + 1) * 320 * 4);
      }
    })
  );
  fs.writeFileSync(path.join(dir, 'video-contact-sheet.png'), PNG.sync.write(contact));
}
fs.writeFileSync(path.join(dir, 'media-validation.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.files.map(({ filename, pass, width, height, duration, seam, movement }) => ({ filename, pass, width, height, duration, seam, movement })), null, 2));
if (result.files.some((f) => !f.pass)) process.exitCode = 1;
