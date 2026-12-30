CREATE TABLE IF NOT EXISTS watch_later (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  video_id BIGINT NOT NULL,
  UNIQUE KEY user_video (user_id, video_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Only update the bundled sample files. Never touch creator uploads.
UPDATE short_videos SET duration_sec=8 WHERE id BETWEEN 1 AND 12
 AND video_url LIKE '/reels/media/reel-%.mp4' AND duration_sec=10;
UPDATE short_videos SET poster_url='/reels/media/cover-1-shoe.jpg' WHERE id=9 AND poster_url='/reels/media/poster-sports.jpg';
UPDATE short_videos SET poster_url='/reels/media/cover-2-headphone.jpg' WHERE id=2 AND poster_url='/reels/media/poster-audio.jpg';
UPDATE short_videos SET poster_url='/reels/media/cover-3-camera.jpg' WHERE id=11 AND poster_url='/reels/media/poster-camera.jpg';
UPDATE short_videos SET poster_url='/reels/media/cover-4-tent.jpg' WHERE id=4 AND poster_url='/reels/media/poster-outdoor.jpg';
