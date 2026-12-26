import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import ffmpegPath from 'ffmpeg-static'

if (!ffmpegPath) {
  throw new Error('ffmpeg-static binary not found')
}

const mediaDir = resolve('public/media')
const mallImgDir = resolve('../../mall/frontend/public/images')

const jobs = [
  { out: 'reel-01-sports.mp4', src: resolve(mallImgDir, 'news-sports.jpg'), zoomDir: 'in' },
  { out: 'reel-02-audio.mp4', src: resolve(mallImgDir, 'news-audio.jpg'), zoomDir: 'out' },
  { out: 'reel-03-camera.mp4', src: resolve(mallImgDir, 'news-camera.jpg'), zoomDir: 'in' },
  { out: 'reel-04-outdoor.mp4', src: resolve(mallImgDir, 'news-outdoor.jpg'), zoomDir: 'out' },
  { out: 'reel-05-sports.mp4', src: resolve(mallImgDir, 'prod-5-watch.jpg'), zoomDir: 'in' },
  { out: 'reel-06-audio.mp4', src: resolve(mallImgDir, 'prod-6-earbuds.jpg'), zoomDir: 'out' },
  { out: 'reel-07-camera.mp4', src: resolve(mallImgDir, 'prod-7-lens.jpg'), zoomDir: 'in' },
  { out: 'reel-08-outdoor.mp4', src: resolve(mallImgDir, 'prod-8-backpack.jpg'), zoomDir: 'out' },
  { out: 'reel-09-sports.mp4', src: resolve(mallImgDir, 'prod-1-shoe.jpg'), zoomDir: 'in' },
  { out: 'reel-10-audio.mp4', src: resolve(mallImgDir, 'prod-2-headphone.jpg'), zoomDir: 'out' },
  { out: 'reel-11-camera.mp4', src: resolve(mallImgDir, 'prod-3-camera.jpg'), zoomDir: 'in' },
  { out: 'reel-12-outdoor.mp4', src: resolve(mallImgDir, 'prod-4-tent.jpg'), zoomDir: 'out' }
]

for (const job of jobs) {
  const outPath = resolve(mediaDir, job.out)
  if (!existsSync(job.src)) {
    console.error('Missing source image:', job.src)
    continue
  }
  // 540x960 9:16 vertical HD, smooth Ken Burns motion (24fps x 8s = 192 frames), H.264 yuv420p + faststart
  const zExpr = job.zoomDir === 'in'
    ? "min(zoom+0.0012,1.22)"
    : "if(lte(on,1),1.22,max(1.0,zoom-0.0012))"
  const vf = [
    'scale=1080:1920:force_original_aspect_ratio=increase',
    'crop=1080:1920',
    `zoompan=z='${zExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=192:s=540x960:fps=24`,
    'format=yuv420p'
  ].join(',')

  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-i', job.src,
      '-vf', vf,
      '-t', '8',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '26',
      '-movflags', '+faststart',
      '-an',
      outPath
    ],
    { stdio: 'pipe' }
  )
  console.log('Generated:', job.out)
}
