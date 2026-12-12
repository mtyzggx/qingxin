# 清心

一款温柔清新的修仙风自律打卡 PWA，纯本地运行、离线可用、无任何数据上传。

## 使用
1. 部署到任意 HTTPS 静态托管（如 GitHub Pages：仓库 Settings → Pages → 分支 `main` / 根目录）。
2. iPhone Safari 打开网址 → 分享 → 「添加到主屏幕」。

## 文件
- `index.html` / `style.css` / `app.js`：应用本体
- `sw.js`：离线缓存
- `manifest.webmanifest`、`icons/`：主屏图标与清单
- `tools/make_icons.py`：图标生成脚本

数据存储于浏览器 localStorage，请定期在「洞府」页导出备份。
