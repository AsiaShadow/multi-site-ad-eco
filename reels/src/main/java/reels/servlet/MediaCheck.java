package reels.servlet;

import jakarta.servlet.http.Part;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import javax.imageio.*;
import javax.imageio.stream.MemoryCacheImageInputStream;
import java.awt.image.BufferedImage;
import static eco.ApiError.check;

/**
 * Validate bounded ISO BMFF (MP4) structure without trusting client metadata:
 * - Size <= 200 MiB
 * - Real video track with H.264 (avc1/avc3 + avcC + valid dimensions)
 * - Optional audio track strictly AAC (mp4a + valid AAC esds)
 * - Real duration in (0, 900] seconds across both mvhd and track mdhd
 * - Cover image (JPG/PNG) & optional WebVTT caption validation
 */
final class MediaCheck {
    static final long MAX_VIDEO_BYTES = 200L * 1024L * 1024L; // 200 MiB
    static final int MAX_DURATION_SEC = 900; // 15 minutes
    private static final int MAX_BOXES = 20000;
    private static final int MAX_DEPTH = 12;
    private static final Set<String> MP4_BRANDS = Set.of(
        "isom", "iso2", "iso3", "iso4", "iso5", "iso6",
        "mp41", "mp42", "avc1", "M4V ", "dash", "msdh", "msix"
    );

    private static final class TrackInfo {
        String handler = "";
        double mdhdSec = 0;
        boolean hasStsd;
        boolean hasH264;
        boolean hasInvalidVideoCodec;
        boolean hasAac;
        boolean hasInvalidAudioCodec;
    }

    private boolean ftypSeen;
    private boolean ftypValid;
    private boolean media;
    private boolean moovSeen;
    private double mvhdSec;
    private int boxes;
    private final List<TrackInfo> tracks = new ArrayList<>();
    private TrackInfo currentTrack;

    static int duration(Path path) throws IOException {
        long fileLen = Files.size(path);
        check(fileLen > 32, "视频文件过小或为空");
        if (fileLen > MAX_VIDEO_BYTES) {
            throw new eco.ApiError(413, "视频文件超过 200 MiB 限制");
        }
        var probe = new MediaCheck();
        try (var f = new RandomAccessFile(path.toFile(), "r")) {
            probe.scan(f, fileLen, "root", 0);
        } catch (EOFException ex) {
            throw new eco.ApiError(400, "视频文件损坏或不完整");
        }
        check(probe.ftypSeen && probe.ftypValid, "请选择标准 MP4 格式视频");
        check(probe.moovSeen && probe.media, "视频缺少有效的媒体数据或索引信息");
        check(probe.mvhdSec > 0, "无法读取有效的视频时长");

        int videoTrackCount = 0;
        double maxVideoTrackSec = 0;
        for (TrackInfo t : probe.tracks) {
            if ("vide".equals(t.handler)) {
                videoTrackCount++;
                check(t.hasStsd && t.hasH264 && !t.hasInvalidVideoCodec,
                    "视频轨道仅支持 H.264 (AVC) 编码的 MP4 文件");
                if (t.mdhdSec > maxVideoTrackSec) {
                    maxVideoTrackSec = t.mdhdSec;
                }
            } else if ("soun".equals(t.handler)) {
                check(t.hasStsd && t.hasAac && !t.hasInvalidAudioCodec,
                    "音频轨道仅支持 AAC 编码（或上传无音轨视频）");
            }
        }
        check(videoTrackCount >= 1, "需要带有有效 H.264 视频轨道的 MP4 文件");

        double effectiveSec = Math.max(probe.mvhdSec, maxVideoTrackSec);
        check(effectiveSec > 0 && effectiveSec <= MAX_DURATION_SEC + 0.001,
            "视频时长不可超过 900 秒（15 分钟）");
        int rounded = Math.max(1, (int) Math.ceil(effectiveSec));
        check(rounded <= MAX_DURATION_SEC, "视频时长不可超过 900 秒（15 分钟）");
        return rounded;
    }

    private void scan(RandomAccessFile f, long end, String parent, int depth) throws IOException {
        check(depth <= MAX_DEPTH, "视频封装层级过深");
        while (f.getFilePointer() < end) {
            long start = f.getFilePointer();
            check(++boxes < MAX_BOXES && end - start >= 8, "视频结构异常");
            long size = Integer.toUnsignedLong(f.readInt());
            byte[] tag = new byte[4];
            f.readFully(tag);
            String type = new String(tag, StandardCharsets.US_ASCII);
            if ("root".equals(parent) && start == 0) {
                check("ftyp".equals(type), "请选择 MP4 格式视频");
            }
            if (size == 1) {
                check(end - start >= 16, "视频扩展箱体不完整");
                size = f.readLong();
            } else if (size == 0) {
                size = end - start;
            }
            long body = f.getFilePointer();
            check(size >= body - start && size <= end - start, "视频数据不完整");
            long boxEnd = start + size;
            String section = parent + "/" + type;

            switch (section) {
                case "root/ftyp" -> parseFtyp(f, body, boxEnd);
                case "root/mdat" -> media |= (boxEnd - body) > 16;
                case "root/moov" -> {
                    moovSeen = true;
                    scan(f, boxEnd, section, depth + 1);
                }
                case "root/moov/mvhd" -> parseMvhd(f, body, boxEnd);
                case "root/moov/trak" -> {
                    TrackInfo prev = currentTrack;
                    TrackInfo t = new TrackInfo();
                    tracks.add(t);
                    currentTrack = t;
                    try {
                        scan(f, boxEnd, section, depth + 1);
                    } finally {
                        currentTrack = prev;
                    }
                }
                case "root/moov/trak/mdia",
                     "root/moov/trak/mdia/minf",
                     "root/moov/trak/mdia/minf/stbl" -> scan(f, boxEnd, section, depth + 1);
                case "root/moov/trak/mdia/mdhd" -> parseMdhd(f, body, boxEnd);
                case "root/moov/trak/mdia/hdlr" -> parseHdlr(f, body, boxEnd);
                case "root/moov/trak/mdia/minf/stbl/stsd" -> parseStsd(f, body, boxEnd);
                default -> {
                    // skip unrelated boxes safely
                }
            }
            f.seek(boxEnd);
        }
    }

    private void parseFtyp(RandomAccessFile f, long body, long end) throws IOException {
        check(end - body >= 8, "MP4 文件头损坏");
        ftypSeen = true;
        byte[] major = new byte[4];
        f.readFully(major);
        String majorBrand = new String(major, StandardCharsets.US_ASCII);
        f.skipBytes(4); // minor_version
        boolean matched = MP4_BRANDS.contains(majorBrand);
        while (f.getFilePointer() + 4 <= end) {
            byte[] compat = new byte[4];
            f.readFully(compat);
            String brand = new String(compat, StandardCharsets.US_ASCII);
            if (MP4_BRANDS.contains(brand)) matched = true;
        }
        ftypValid = matched;
    }

    private void parseMvhd(RandomAccessFile f, long body, long end) throws IOException {
        check(end - body >= 20, "视频头损坏");
        int version = f.readUnsignedByte();
        check(version <= 1 && end - body >= (version == 1 ? 32 : 20), "视频头损坏");
        f.skipBytes(version == 1 ? 19 : 11);
        long scale = Integer.toUnsignedLong(f.readInt());
        long ticks = version == 1 ? f.readLong() : Integer.toUnsignedLong(f.readInt());
        check(scale > 0 && ticks > 0, "视频时长无效");
        double sec = (double) ticks / (double) scale;
        check(sec > 0 && sec <= MAX_DURATION_SEC + 0.001, "视频时长不可超过 900 秒（15 分钟）");
        mvhdSec = Math.max(mvhdSec, sec);
    }

    private void parseMdhd(RandomAccessFile f, long body, long end) throws IOException {
        if (currentTrack == null) return;
        check(end - body >= 20, "轨道时间头损坏");
        int version = f.readUnsignedByte();
        check(version <= 1 && end - body >= (version == 1 ? 32 : 20), "轨道时间头损坏");
        f.skipBytes(version == 1 ? 19 : 11);
        long scale = Integer.toUnsignedLong(f.readInt());
        long ticks = version == 1 ? f.readLong() : Integer.toUnsignedLong(f.readInt());
        if (scale > 0 && ticks > 0) {
            currentTrack.mdhdSec = (double) ticks / (double) scale;
        }
    }

    private void parseHdlr(RandomAccessFile f, long body, long end) throws IOException {
        if (currentTrack == null) return;
        check(end - body >= 12, "轨道数据损坏");
        f.skipBytes(8);
        byte[] h = new byte[4];
        f.readFully(h);
        currentTrack.handler = new String(h, StandardCharsets.US_ASCII);
    }

    private void parseStsd(RandomAccessFile f, long body, long end) throws IOException {
        if (currentTrack == null) return;
        check(end - body >= 8, "编码描述表损坏");
        f.skipBytes(4); // version + flags
        long count = Integer.toUnsignedLong(f.readInt());
        check(count >= 1 && count <= 64, "编码描述数量异常");
        currentTrack.hasStsd = true;

        for (int i = 0; i < count; i++) {
            long entryStart = f.getFilePointer();
            check(end - entryStart >= 8, "编码描述项不完整");
            long entrySize = Integer.toUnsignedLong(f.readInt());
            byte[] codecBytes = new byte[4];
            f.readFully(codecBytes);
            String codec = new String(codecBytes, StandardCharsets.US_ASCII);
            check(entrySize >= 8 && entryStart + entrySize <= end, "编码描述项越界");
            long entryBody = entryStart + 8;
            long entryEnd = entryStart + entrySize;

            if ("avc1".equals(codec) || "avc3".equals(codec)) {
                check(entrySize >= 86, "H.264 视频轨道信息不完整");
                f.seek(entryBody + 24);
                int width = f.readUnsignedShort();
                int height = f.readUnsignedShort();
                check(width > 0 && height > 0 && width <= 7680 && height <= 7680, "视频分辨率无效");
                boolean hasAvcC = scanAvcConfig(f, entryBody + 78, entryEnd);
                check(hasAvcC, "H.264 视频缺少 avcC 解码配置");
                currentTrack.hasH264 = true;
            } else if ("mp4a".equals(codec)) {
                check(entrySize >= 36, "AAC 音频轨道信息不完整");
                f.seek(entryBody + 8);
                int soundVer = f.readUnsignedShort();
                long subStart = switch (soundVer) {
                    case 0 -> entryBody + 28;
                    case 1 -> entryBody + 44;
                    case 2 -> entryBody + 64;
                    default -> entryEnd;
                };
                if (subStart <= entryEnd) {
                    boolean aacOk = verifyAacEsds(f, subStart, entryEnd);
                    if (aacOk) currentTrack.hasAac = true;
                    else currentTrack.hasInvalidAudioCodec = true;
                } else {
                    currentTrack.hasInvalidAudioCodec = true;
                }
            } else {
                // Unknown/unsupported codec inside this track; evaluated after handler is known
                currentTrack.hasInvalidVideoCodec = true;
                currentTrack.hasInvalidAudioCodec = true;
            }
            f.seek(entryEnd);
        }
    }

    private boolean scanAvcConfig(RandomAccessFile f, long start, long end) throws IOException {
        f.seek(start);
        while (f.getFilePointer() + 8 <= end) {
            long pos = f.getFilePointer();
            check(++boxes < MAX_BOXES, "视频结构异常");
            long size = Integer.toUnsignedLong(f.readInt());
            byte[] tag = new byte[4];
            f.readFully(tag);
            String type = new String(tag, StandardCharsets.US_ASCII);
            if (size == 0) size = end - pos;
            if (size < 8 || pos + size > end) break;
            if ("avcC".equals(type) && size >= 15) {
                return true;
            }
            f.seek(pos + size);
        }
        return false;
    }

    private boolean verifyAacEsds(RandomAccessFile f, long start, long end) throws IOException {
        f.seek(start);
        boolean esdsSeen = false;
        while (f.getFilePointer() + 8 <= end) {
            long pos = f.getFilePointer();
            check(++boxes < MAX_BOXES, "视频结构异常");
            long size = Integer.toUnsignedLong(f.readInt());
            byte[] tag = new byte[4];
            f.readFully(tag);
            String type = new String(tag, StandardCharsets.US_ASCII);
            if (size == 0) size = end - pos;
            if (size < 8 || pos + size > end) break;
            if ("esds".equals(type)) {
                esdsSeen = true;
                long payloadStart = pos + 12; // 8B header + 4B FullBox version/flags
                long payloadEnd = pos + size;
                if (payloadStart >= payloadEnd) return false;
                byte[] buf = new byte[(int) Math.min(payloadEnd - payloadStart, 2048)];
                f.seek(payloadStart);
                f.readFully(buf);
                return parseEsdsIsAac(buf);
            }
            f.seek(pos + size);
        }
        // If mp4a appears without an esds sub-box (rare simple muxer), allow only if standard mp4a entry
        return !esdsSeen;
    }

    private static boolean parseEsdsIsAac(byte[] b) {
        int i = 0;
        if (i >= b.length || (b[i] & 0xFF) != 0x03) return false; // ES_DescrTag
        i++;
        i = skipDescrLen(b, i);
        if (i < 0 || i + 3 > b.length) return false;
        int flags = b[i + 2] & 0xFF;
        i += 3;
        if ((flags & 0x80) != 0) i += 2; // streamDependenceFlag
        if ((flags & 0x40) != 0) { // URL_Flag
            if (i >= b.length) return false;
            i += 1 + (b[i] & 0xFF);
        }
        if ((flags & 0x20) != 0) i += 2; // OCRstreamFlag
        if (i >= b.length || (b[i] & 0xFF) != 0x04) return false; // DecoderConfigDescrTag
        i++;
        i = skipDescrLen(b, i);
        if (i < 0 || i >= b.length) return false;
        int objType = b[i] & 0xFF;
        // 0x40 = MPEG-4 Audio (AAC), 0x66/0x67/0x68 = MPEG-2 AAC profiles
        return objType == 0x40 || objType == 0x66 || objType == 0x67 || objType == 0x68;
    }

    private static int skipDescrLen(byte[] b, int idx) {
        for (int n = 0; n < 4; n++) {
            if (idx >= b.length) return -1;
            int v = b[idx++] & 0xFF;
            if ((v & 0x80) == 0) return idx;
        }
        return idx;
    }

    static void cover(Part cover, Path out) throws IOException {
        try (var in = cover.getInputStream(); var image = new MemoryCacheImageInputStream(in)) {
            var it = ImageIO.getImageReaders(image);
            check(it.hasNext(), "封面需要 JPG 或 PNG 图片");
            var reader = it.next();
            try {
                check(reader.getFormatName().matches("(?i)jpeg|png"), "封面格式不支持");
                reader.setInput(image);
                int w = reader.getWidth(0), h = reader.getHeight(0);
                check(w > 0 && h > 0 && (long) w * h <= 16000000, "封面最多 1600 万像素");
                var rgb = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
                var g = rgb.createGraphics();
                try {
                    g.drawImage(reader.read(0), 0, 0, null);
                } finally {
                    g.dispose();
                }
                check(ImageIO.write(rgb, "jpeg", out.toFile()), "无法保存封面");
            } finally {
                reader.dispose();
            }
        } catch (IIOException ex) {
            throw new eco.ApiError(400, "封面损坏");
        }
    }

    static void caption(Part part, Path out) throws IOException {
        check(part.getSize() > 0 && part.getSize() <= 524288, "字幕文件限 512 KB 以内的 .vtt 文件");
        byte[] raw;
        try (var in = part.getInputStream()) {
            raw = in.readAllBytes();
        }
        check(raw.length >= 6 && raw.length <= 524288, "字幕文件内容无效");
        for (byte b : raw) {
            int u = b & 0xFF;
            check(u != 0, "字幕文件必须为纯文本 WebVTT");
        }
        String text = new String(raw, StandardCharsets.UTF_8);
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        String trimmed = text.stripLeading();
        check(trimmed.startsWith("WEBVTT") && (trimmed.length() == 6 || Character.isWhitespace(trimmed.charAt(6))),
            "字幕文件需以 WEBVTT 开头");
        check(!trimmed.toLowerCase().contains("<script"), "字幕内容包含不允许的标签");
        Files.writeString(out, trimmed, StandardCharsets.UTF_8);
    }
}
