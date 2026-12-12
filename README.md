# 你画我猜 · 在线联机 / 同屏

不同网络也能一起玩的「你画我猜」。

房主创建房间，把 4 位房间码或邀请链接发给朋友。每个人在自己手机上实时看画、打字抢答；也可以回到原来的玩法，一部手机传着画。

![首页预览](screenshots/home.png)

| 在线房间 | 同一块实时画布 |
| --- | --- |
| ![在线房间](screenshots/online-lobby.png) | ![实时画布](screenshots/online-draw.png) |
| **本轮结算** | **最终排名** |
| ![本轮结算](screenshots/online-result.png) | ![最终排名](screenshots/online-final.png) |
| **AI 出题** | |
| ![AI 出题](screenshots/ai.png) | |

## 两种玩法

### 在线联机

- 房主创建房间，2–8 人通过 **4 位房间码 / 邀请链接** 加入，可跨网络。
- 开局前房主可以修改题库、每轮时间、每人轮数；支持 AI 出题。
- 每轮画手从 3 个词里选一个，在自己手机上画，所有人在同一块画布上实时看到。
- 其他人在输入框里抢答；**第一个猜中**的人 +2 分，画手 +1 分。
- 没人猜中则本轮不得分。所有回合结束后按总分排名。
- 断线会自动重连；画手掉线会暂停计时；房主离开会自动把房主转给下一位在线玩家。
- 游戏开始后不再接受新玩家，等下一局再加入。

### 同屏玩

- 一部手机传着画，仍然保留原来的同屏玩法。
- 画手选词 → 画 → 其他人喊答案 → 画手选谁猜中了。
- 也有计时、计分、最终排名。

## 快速开始

### Windows 一键启动

1. 安装 [Python 3](https://www.python.org/downloads/)，安装时勾选 **Add Python to PATH**。
2. 双击 **`启动游戏.bat`**。
3. 电脑浏览器会打开 `http://127.0.0.1:8000`。
4. 手机与电脑在同一 Wi-Fi 时，也可以打开启动窗口显示的局域网地址，例如：

   ```text
   http://192.168.1.23:8000
   ```

第一次启动如果 Windows 防火墙询问是否允许 Python 访问网络，请选择「专用网络」。

> 直接双击 `index.html` 仍然可以玩同屏模式和本地灵感包，但没有在线房间和 AI（在线联机需要服务器）。

### macOS / Linux

```bash
cd draw-guess
python3 server.py --open
```

如果没有 `python3`，把命令换成 `python`。

## 跨网络怎么联机

在线模式必须有一个公网可访问的服务器。项目自带三种方式，详见 [公网联机说明.md](公网联机说明.md)：

### 1. Serveo 临时公网（最快）

先启动本地服务器：

```bash
python server.py --port 8000
```

另开一个终端：

```bash
ssh -T -R 80:127.0.0.1:8000 serveo.net
```

终端会输出一个 `https://xxx.serveousercontent.com` 地址。浏览器第一次访问时，请带上：

```text
https://xxx.serveousercontent.com/?serveo-skip-browser-warning=true
```

进入后创建房间。房间邀请链接会自动把房间码放到 `#` 后面，并保留 Serveo 的免警告参数。这样朋友首次打开邀请链接也不会看到拦截页。

Serveo 的免费地址是临时的，隧道关闭就失效。

### 2. Render（长期地址）

把项目推到 GitHub，在 Render 里用 **Blueprint** 选择仓库即可。`render.yaml` 已经写好，WebSocket 可直接工作。免费实例闲置后会休眠，首次打开慢几秒。

### 3. Docker / 自己的服务器

```bash
docker build -t draw-guess .
docker run -d --name draw-guess -p 8000:8000 --restart unless-stopped draw-guess
```

使用 Nginx / Caddy 反向代理时，需要转发 WebSocket。示例配置在 [公网联机说明.md](公网联机说明.md)。

## AI 出题

AI 出题默认使用 DeepSeek，也支持通过环境变量切换到其他 OpenAI 兼容接口。

### 方式 A：在网页里填 Key

1. 打开 AI 出题 → **AI 连接设置**。
2. 填入 DeepSeek API Key，保存。
3. 输入主题、难度、数量，点生成。

Key 只保存在当前浏览器的 `localStorage` 里，生成时会经本地服务转发给 AI 接口。默认地址和模型由服务器决定：

```text
接口地址：https://api.deepseek.com
模型：deepseek-chat
```

### 方式 B：放在 `.env` 里（推荐）

复制 `.env.example` 为 `.env`：

```env
DEEPSEEK_API_KEY=sk-你的密钥
```

重启服务器后生效。使用服务端 Key 时，**不要把这个网站直接公开给不受信任的人**，否则别人可能消耗你的额度。

### 没有 Key

可以点「没有密钥？先用本地灵感包」。它会从内置主题词库随机出一套词，不调用 AI、不消耗额度。

### 自定义 AI 接口

为了公网部署安全，默认禁止浏览器指定任意接口地址（避免 SSRF）。需要自定义时，在 `.env` 或环境变量中设置：

```env
AI_ALLOW_CLIENT_ENDPOINT=1
DEEPSEEK_BASE_URL=https://你的接口地址
DEEPSEEK_MODEL=你的模型名
```

## 房间规则

- 房间码为 4 位数字，最多 8 人。
- 至少 **2 位在线玩家**、题库至少 **6 个词**才能开局。
- 选词限时 30 秒；画手超时未选会自动选一个。
- 每轮画完或猜中后展示 5 秒结果，然后自动进入下一轮；房主可以提前点下一轮。
- 房主可以随时「跳过」卡住的回合。
- 房间保存在服务器内存中，服务器重启后房间会失效；空房间 30 分钟后自动清理。
- 游戏开始后不能加入新玩家；断线玩家用同一浏览器会自动重连。

## 文件结构

```text
draw-guess/
├─ index.html               页面结构（同屏 + 在线）
├─ assets/
│  ├─ styles.css            移动端视觉与响应式样式
│  ├─ data.js               内置主题词包
│  └─ app.js                同屏玩法、联机客户端、画布同步
├─ server.py                静态服务器 + AI 代理 + WebSocket 入口
├─ online.py                房间、计时、计分、画布同步服务
├─ Dockerfile
├─ render.yaml
├─ Procfile
├─ 公网联机说明.md
├─ 启动游戏.bat
├─ start.sh
├─ manifest.webmanifest
├─ screenshots/
└─ README.md
```

## 安全说明

- 这是朋友聚会用的轻量联机游戏，没有账号系统。房间码相当于房间口令，请不要把公开链接发到不可信的公开渠道。
- 公网部署时，不要在 `.env` 中放置有余额的 AI Key 后完全公开网站；更安全的做法是让玩家在浏览器里填自己的 Key，或给网站加访问控制。
- AI 请求有简单限流（每个来源每分钟 12 次）。
- 房间和画布数据只保存在服务器内存中，不落盘。
- 用浏览器填写的 Key 会保存在本机 `localStorage`，生成时通过你的服务器转发给 AI 服务商。使用公共设备时请记得清除。
