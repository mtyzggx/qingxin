"""生成应用图标（纯 Python，无依赖）：奶白→雾粉渐变底 + 柔光月轮 + 一叶青。"""
import zlib, struct, math, os

def png(path, size):
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            u, v = x / size, y / size
            # 背景：上奶白下雾粉，带一丝雾青
            t = v
            r = 253 * (1 - t) + 244 * t
            g = 247 * (1 - t) + 214 * t
            b = 244 * (1 - t) + 222 * t
            # 月轮
            cx, cy, R = 0.5, 0.46, 0.25
            d = math.hypot(u - cx, v - cy)
            glow = max(0.0, 1 - d / 0.42) ** 2 * 0.35
            r, g, b = r + (255 - r) * glow, g + (255 - g) * glow, b + (255 - b) * glow
            a = min(1.0, max(0.0, (R - d) * size / 1.5))
            # 月牙：减去偏移圆
            d2 = math.hypot(u - (cx + 0.1), v - (cy - 0.07))
            a2 = min(1.0, max(0.0, (0.21 - d2) * size / 1.5))
            moon = a * (1 - a2)
            mr, mg, mb = 178, 214, 206  # 雾青
            r, g, b = r + (mr - r) * moon, g + (mg - g) * moon, b + (mb - b) * moon
            # 小星点
            ds = math.hypot(u - 0.66, v - 0.36)
            sa = min(1.0, max(0.0, (0.028 - ds) * size / 1.5))
            r, g, b = r + (240 - r) * sa, g + (170 - g) * sa, b + (186 - b) * sa
            # 底部水波
            wy = 0.76 + 0.012 * math.sin(u * 14)
            wa = min(1.0, max(0.0, (abs(v - wy) < 0.008) * 1.0)) * 0.55
            r, g, b = r + (190 - r) * wa, g + (220 - g) * wa, b + (214 - b) * wa
            row += bytes([int(r), int(g), int(b)])
        rows.append(bytes(row))
    raw = b"".join(rows)
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) \
        + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    open(path, "wb").write(data)

root = os.path.join(os.path.dirname(__file__), "..", "icons")
os.makedirs(root, exist_ok=True)
for s in (180, 192, 512):
    png(os.path.join(root, f"icon-{s}.png"), s)
print("ok")
