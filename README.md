---
title: Joker Mahjong Online
emoji: 🀄
colorFrom: green
colorTo: red
sdk: docker
app_port: 7860
pinned: false
---

# 小丑麻将 · Joker Mahjong (多人在线联机版)

底层为纯正四人麻将（25,000 点制、吃碰明暗加杠、荣和/自摸、流局罚符、击飞），融合《小丑牌（Balatro）》蓝底分 × 红倍率、护身符构筑、特殊材质牌、偷天换日与局间神秘雀摊，并内置 19 个 CC0 真实麻将实录采样音效与渐进式新手教学。

## 联机玩法
1. 打开网页后点击大厅的 **「🌐 在线联机房间」**。
2. 创建房间生成 4 位房间号，点击 **「🔗 复制邀请链接」** 发给异地朋友。
3. 支持 **2~4 位真人同桌**，空位可一键由 AI 自动补位，直接开局。

## 本地开发与启动
```bash
pnpm install
pnpm build
pnpm start
```
默认单端口同时提供静态页面（`/`）、健康检查（`/health`）与联机 WebSocket（`/ws`）。
