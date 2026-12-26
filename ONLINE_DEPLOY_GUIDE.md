# 《小丑麻将》免费云端部署指南（无需开自己电脑，异地随时和朋友开黑）

本项目已升级为 **单端口一体化在线联机架构**（一个 Node.js 服务同时托管前端页面、19 个真实麻将 `.ogg` 音频以及 `/ws` WebSocket 实时联机房间），天然适配全部主流免费云平台。

---

## 一、推荐方案：Render 免费部署（免信用卡、3 分钟拿到永久网址）

1. **上传代码到 GitHub**
   - 在 [github.com](https://github.com) 新建一个仓库（公开或私有均可），把本项目推送上去（注意：只需提交代码与 `public/`，`node_modules/` 和 `dist/` 无需上传）。
2. **在 Render 一键创建服务**
   - 打开 [render.com](https://render.com) 用 GitHub 登录；
   - 点击右上角 **New + → Blueprint**（或者 **Web Service**），选中你刚推送的仓库；
   - 仓库内已自带 `render.yaml`，Render 会自动识别：
     - **Build Command**：`npm install && npm run build`
     - **Start Command**：`npm start`
     - **Health Check Path**：`/health`
     - **Plan**：`Free`（免费）
   - 点击 **Apply / Create Web Service**，等待约 2 分钟构建完成。
3. **和异地朋友开黑（2 真人 + 2 人机）**
   - 构建完成后，Render 会给你一个永久网址，例如：`https://joker-mahjong-online.onrender.com`；
   - **你（房主）**：打开网址 → 点 **「🌐 在线联机开黑」** → 填昵称 → 选 **「2 真人 + 2 人机」** 和复杂度 → 点 **「创建房间」** → 点 **「复制邀请链接发给好友」**；
   - **异地朋友**：微信点开你的链接（自动带 `?room=XXXX` 填好房间号）→ 填昵称点 **「加入房间入座」**；
   - **开打！**：你点 **「立即开局」**，你坐东家、朋友坐南家、AI 自动坐西/北家，各自只看自己手牌互不偷看，真实麻将「啪啪」声与 **💣 炸弹 / 🚀 王炸** 全桌同步！

> **小提示**：Render 免费档在 15 分钟无人访问后会自动休眠，下次打开网址首次唤醒大约需要等待 20~35 秒，唤醒后整晚联机都丝滑流畅。

---

## 二、备选方案：Docker 一键部署（Zeabur / Koyeb / Fly.io / 自己的云服务器）

仓库根目录已准备好 `Dockerfile`，支持任意容器平台直接构建运行：

```bash
docker build -t joker-mahjong .
docker run -p 5173:5173 joker-mahjong
```

本地测试完整联机服务也非常简单：

```bash
pnpm build
pnpm start
```

启动后打开 `http://localhost:5173/`（同一 Wi-Fi 下朋友打开你的局域网 IP 如 `http://192.168.1.10:5173/`）即可体验完全一致的在线联机房间！
