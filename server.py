#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
你画我猜 · 本地 / 在线服务器
--------------------------
一个零依赖的小服务器：
  * 托管这个目录里的网页
  * 提供 /api/health 和 /api/generate
  * 把 AI 请求转发给 DeepSeek（或环境变量指定的兼容接口）
  * 通过 /ws 提供 WebSocket 在线房间

运行：
    python server.py
    python server.py --port 8001 --open
"""

from __future__ import annotations

import argparse
import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from online import MANAGER as ONLINE_MANAGER
from online import VERSION as ONLINE_VERSION
from online import handle_websocket

BASE_DIR = Path(__file__).resolve().parent
VERSION = "1.1.0"
DEFAULT_BASE_URL = "https://api.deepseek.com"
DEFAULT_MODEL = "deepseek-chat"
MAX_BODY_BYTES = 96 * 1024
MAX_TOPIC_CHARS = 80
MAX_EXTRA_CHARS = 80
MAX_COUNT = 50
MIN_COUNT = 3
UPSTREAM_TIMEOUT = 65


def load_dotenv() -> None:
    """读取同目录的 .env（不覆盖已经存在的环境变量）。"""
    env_path = BASE_DIR / ".env"
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value
    except OSError:
        pass


load_dotenv()

ENV_API_KEY = (
    os.environ.get("DEEPSEEK_API_KEY", "").strip()
    or os.environ.get("AI_API_KEY", "").strip()
)
ENV_BASE_URL = (os.environ.get("DEEPSEEK_BASE_URL", "").strip() or DEFAULT_BASE_URL).rstrip("/")
ENV_MODEL = os.environ.get("DEEPSEEK_MODEL", "").strip() or DEFAULT_MODEL
ALLOW_CLIENT_AI_ENDPOINT = os.environ.get("AI_ALLOW_CLIENT_ENDPOINT", "").strip().lower() in {
    "1", "true", "yes", "on"
}
AI_RATE_LIMIT = 12
AI_RATE_WINDOW = 60
AI_RATE_LOCK = threading.Lock()
AI_RATE_BUCKETS: dict[str, list[float]] = {}


def allow_ai_request(client_ip: str) -> bool:
    """简单限流：同一来源每分钟最多 12 次 AI 出题请求。"""
    now = time.time()
    with AI_RATE_LOCK:
        bucket = AI_RATE_BUCKETS.get(client_ip, [])
        bucket = [stamp for stamp in bucket if now - stamp < AI_RATE_WINDOW]
        if len(bucket) >= AI_RATE_LIMIT:
            AI_RATE_BUCKETS[client_ip] = bucket
            return False
        bucket.append(now)
        AI_RATE_BUCKETS[client_ip] = bucket
        return True


def lan_ipv4_addresses() -> list[str]:
    """尽量找出本机在局域网中的 IPv4 地址。"""
    addresses: list[str] = []

    def add(address: str) -> None:
        if address and not address.startswith("127.") and address not in addresses:
            addresses.append(address)

    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect(("8.8.8.8", 80))
            add(sock.getsockname()[0])
        finally:
            sock.close()
    except OSError:
        pass

    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            add(info[4][0])
    except OSError:
        pass
    return addresses


def normalize_chat_url(base_url: str) -> str:
    base = (base_url or DEFAULT_BASE_URL).strip().rstrip("/")
    if base.endswith("/chat/completions"):
        return base
    return base + "/chat/completions"


def difficulty_text(level: str) -> str:
    if level == "easy":
        return "轻松：日常生活里常见的物品、动物、食物或简单动作，具体、直观、几乎人人都能一眼画出来"
    if level == "hard":
        return (
            "抽象：主要出情绪、状态、成语、互联网/社会现象、科幻或超现实场景，"
            "要能通过象征和意象画出来，但不要纯谐音或无法表达的词。"
            "参考方向：精神内耗、社恐、时间循环、信息茧房、画饼充饥、脑内小剧场、平行宇宙、拖延症。"
        )
    return (
        "混合：大约一半是具体常见的东西，至少三分之一是成语、情绪、抽象状态或场景，"
        "让题目有联想空间，不要一整批都是物品"
    )


def build_messages(
    topic: str, difficulty: str, count: int, extra: str = ""
) -> list[dict[str, str]]:
    system_prompt = (
        "你是一个中文「你画我猜」出题引擎。请根据主题、难度和数量生成适合画的词语。\n"
        "硬性要求：\n"
        "1. 每个词 2 到 8 个汉字，必须能通过简笔画、符号或画面隐喻表达；"
        "不要出纯谐音梗、纯文字梗、需要长篇解释或完全无法画出的词。\n"
        "2. 难度决定抽象程度：轻松偏具体；混合至少三分之一抽象；抽象档大多数是"
        "情绪、状态、成语、社会现象、科幻或超现实概念。抽象词也要能画，不要只堆名词。\n"
        "3. 不要出现品牌、真人姓名、影视动漫 IP、英文、数字编号或标点符号。\n"
        "4. 同一批词要有变化，避免近义词、同一场景重复；数量多时可从主题的相关"
        "子场景、情绪和隐喻扩展，但不要用近义词凑数。\n"
        "5. 只输出合法 JSON，格式为 {\"words\":[\"词1\",\"词2\"]}。"
        "不要输出 Markdown 代码块，不要解释，不要额外文字。\n"
    )
    theme = topic or "随机惊喜（由你选择一个有趣、多元的方向）"
    extra_line = (
        f"附加要求（不得违反上面的硬性规则）：{extra}\n" if extra else ""
    )
    user_prompt = (
        f"主题：{theme}\n"
        f"难度：{difficulty_text(difficulty)}\n"
        f"数量：正好 {count} 个，尽量输出满 {count} 个；不要少太多，也不要用近义词凑数。\n"
        f"{extra_line}"
        "现在请输出 JSON。"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def clean_generated_words(raw_words: object, limit: int) -> list[str]:
    if not isinstance(raw_words, list):
        return []
    result: list[str] = []
    seen: set[str] = set()
    for raw in raw_words:
        if not isinstance(raw, (str, int, float)):
            continue
        word = str(raw).strip()
        word = re.sub(r"^\s*(?:\d+\s*[.、):：]|[-•])\s*", "", word)
        word = word.strip(" \t\r\n\"'“”‘’「」")
        word = re.sub(r"\s+", "", word)
        if not word:
            continue
        if len(word) > 12 or len(word) < 1:
            continue
        if re.search(r"[，。！？、；：,.!?;:()（）【】\[\]<>/\\|]", word):
            continue
        if word in seen:
            continue
        seen.add(word)
        result.append(word)
        if len(result) >= limit:
            break
    return result


def extract_words(content: str) -> list[str]:
    if not isinstance(content, str):
        return []
    text = content.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)

    data = None
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            try:
                data = json.loads(text[start:end + 1])
            except json.JSONDecodeError:
                data = None
        if data is None:
            start = text.find("[")
            end = text.rfind("]")
            if start != -1 and end > start:
                try:
                    data = json.loads(text[start:end + 1])
                except json.JSONDecodeError:
                    data = None

    if isinstance(data, dict):
        for key in ("words", "items", "list", "result"):
            if key in data:
                return data[key] if isinstance(data[key], list) else []
        return []
    if isinstance(data, list):
        return data
    return []


class ApiError(Exception):
    def __init__(self, code: str, message: str, status: int = 502):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def request_ai(payload: dict) -> tuple[list[str], str, str]:
    topic = str(payload.get("topic", "") or "").strip()[:MAX_TOPIC_CHARS]
    extra = str(payload.get("extra", "") or "").strip()[:MAX_EXTRA_CHARS]
    difficulty = str(payload.get("difficulty", "mixed") or "mixed").strip().lower()
    if difficulty not in {"easy", "mixed", "hard"}:
        difficulty = "mixed"

    try:
        count = int(payload.get("count", 20))
    except (TypeError, ValueError):
        count = 20
    count = max(MIN_COUNT, min(MAX_COUNT, count))

    client_key = payload.get("apiKey")
    client_key = str(client_key).strip() if client_key else ""
    api_key = client_key or ENV_API_KEY
    if not api_key:
        raise ApiError("NO_KEY", "还没有配置 API Key", 400)

    # 使用服务端环境变量密钥时，接口地址和模型也以服务端配置为准。
    # 只有明确开启 AI_ALLOW_CLIENT_ENDPOINT=1 时，浏览器才可指定任意兼容接口；
    # 默认关闭，避免公网部署时把 AI 代理变成 SSRF 入口。
    using_server_key = not client_key
    allow_custom_endpoint = ALLOW_CLIENT_AI_ENDPOINT and not using_server_key
    base_url = (
        str(payload.get("baseUrl", "") or "").strip() or ENV_BASE_URL
        if allow_custom_endpoint
        else ENV_BASE_URL
    )
    if not re.match(r"^https?://", base_url, flags=re.IGNORECASE):
        raise ApiError("BAD_BASE_URL", "接口地址必须以 http:// 或 https:// 开头", 400)
    if len(base_url) > 300:
        raise ApiError("BAD_BASE_URL", "接口地址太长", 400)

    model = (
        str(payload.get("model", "") or "").strip() or ENV_MODEL
        if allow_custom_endpoint
        else ENV_MODEL
    )
    if len(model) > 100:
        raise ApiError("BAD_MODEL", "模型名称太长", 400)

    request_body = {
        "model": model,
        "messages": build_messages(topic, difficulty, count, extra),
        "temperature": 1.12,
        "max_tokens": max(1800, min(5000, count * 80)),
        "stream": False,
    }
    body = json.dumps(request_body, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        normalize_chat_url(base_url),
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": "Bearer " + api_key,
            "User-Agent": "DrawGuess-Local/" + VERSION,
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=UPSTREAM_TIMEOUT) as response:
            raw = response.read(2 * 1024 * 1024)
            charset = response.headers.get_content_charset() or "utf-8"
            response_text = raw.decode(charset, errors="replace")
    except urllib.error.HTTPError as error:
        error_text = ""
        try:
            error_text = error.read(32 * 1024).decode("utf-8", errors="replace")
        except OSError:
            pass
        if error.code in (401, 403):
            raise ApiError("UPSTREAM_AUTH", "API Key 无效或没有权限", 502) from error
        if error.code == 402:
            raise ApiError("UPSTREAM_AUTH", "账户余额不足，无法生成", 502) from error
        if error.code == 429:
            raise ApiError("UPSTREAM_RATE", "请求太频繁，请稍后再试", 502) from error
        detail = ""
        try:
            data = json.loads(error_text)
            detail = str(data.get("error", {}).get("message", "")) if isinstance(data.get("error"), dict) else ""
        except (json.JSONDecodeError, AttributeError):
            detail = error_text.strip()[:200]
        message = f"AI 接口返回错误（HTTP {error.code}）"
        if detail:
            message += "：" + detail
        raise ApiError("UPSTREAM_ERROR", message, 502) from error
    except (urllib.error.URLError, TimeoutError, socket.timeout) as error:
        raise ApiError("UPSTREAM_UNREACHABLE", "连不上 AI 接口，请检查网络或接口地址", 504) from error

    try:
        data = json.loads(response_text)
    except json.JSONDecodeError as error:
        raise ApiError("BAD_RESPONSE", "AI 接口返回了无法解析的内容", 502) from error

    try:
        content = data["choices"][0]["message"]["content"]
        if isinstance(content, list):
            content = "".join(
                part.get("text", "") for part in content if isinstance(part, dict)
            )
    except (KeyError, IndexError, TypeError) as error:
        raise ApiError("BAD_RESPONSE", "AI 返回的数据格式不正确", 502) from error

    words = clean_generated_words(extract_words(content), count)
    if not words:
        raise ApiError("EMPTY_RESULT", "AI 没有返回可用的词，请换一个主题再试", 502)

    return words, model, base_url


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".ico": "image/x-icon",
    }

    BLOCKED_SUFFIXES = {".py", ".pyc", ".bat", ".cmd", ".ps1", ".sh", ".md", ".env", ".ini", ".log"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def translate_path(self, path: str) -> str:
        """只提供网页资源，避免在局域网里意外暴露 .env 或服务器源码。"""
        translated = super().translate_path(path)
        try:
            resolved = Path(translated).resolve()
            relative = resolved.relative_to(BASE_DIR)
        except (OSError, ValueError):
            return str(BASE_DIR / "__not_found__")
        if any(part.startswith(".") for part in relative.parts):
            return str(BASE_DIR / "__not_found__")
        if resolved.suffix.lower() in self.BLOCKED_SUFFIXES:
            return str(BASE_DIR / "__not_found__")
        return str(resolved)

    def list_directory(self, path):  # noqa: ANN001
        self.send_error(404, "Not found")
        return None

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:
        # 不记录请求头和密钥，保持控制台干净
        if self.path.startswith("/api/"):
            sys.stdout.write("[%s] API %s\n" % (time.strftime("%H:%M:%S"), fmt % args))
            sys.stdout.flush()

    def send_json(self, data: dict, status: int = 200) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/health":
            self.send_json({
                "ok": True,
                "version": VERSION,
                "online": True,
                "onlineVersion": ONLINE_VERSION,
                "rooms": len(ONLINE_MANAGER.rooms),
                "aiConfigured": bool(ENV_API_KEY),
                "allowClientEndpoint": ALLOW_CLIENT_AI_ENDPOINT,
                "defaultModel": ENV_MODEL,
                "defaultBaseUrl": ENV_BASE_URL,
            })
            return
        if path == "/ws":
            handle_websocket(self)
            return
        if path.startswith("/api/"):
            self.send_json({"ok": False, "code": "NOT_FOUND", "message": "接口不存在"}, 404)
            return
        super().do_GET()

    def do_POST(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path != "/api/generate":
            self.send_json({"ok": False, "code": "NOT_FOUND", "message": "接口不存在"}, 404)
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            content_length = 0
        if content_length <= 0:
            self.send_json({"ok": False, "code": "BAD_REQUEST", "message": "请求内容为空"}, 400)
            return
        if content_length > MAX_BODY_BYTES:
            self.send_json({"ok": False, "code": "TOO_LARGE", "message": "请求内容太大"}, 413)
            return

        try:
            raw = self.rfile.read(content_length)
            payload = json.loads(raw.decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("not an object")
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            self.send_json({"ok": False, "code": "BAD_REQUEST", "message": "请求格式不正确"}, 400)
            return

        if not allow_ai_request(self.client_address[0]):
            self.send_json(
                {"ok": False, "code": "RATE_LIMIT", "message": "AI 请求太频繁，请过一会儿再试"},
                429,
            )
            return

        try:
            words, model, base_url = request_ai(payload)
            self.send_json({
                "ok": True,
                "words": words,
                "count": len(words),
                "model": model,
                "baseUrl": base_url,
                "source": "ai",
            })
        except ApiError as error:
            self.send_json(
                {"ok": False, "code": error.code, "message": error.message},
                error.status,
            )
        except Exception:
            # 不把内部堆栈或密钥回显给浏览器
            self.send_json(
                {"ok": False, "code": "SERVER_ERROR", "message": "服务器出错了，请稍后再试"},
                500,
            )


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def print_banner(host: str, port: int) -> None:
    print()
    print("  ┌──────────────────────────────────────────────┐")
    print("  │          你画我猜 · 在线联机 / 同屏           │")
    print("  └──────────────────────────────────────────────┘")
    print()
    print(f"  电脑打开：  http://127.0.0.1:{port}")
    if host in ("0.0.0.0", "::", ""):
        addresses = lan_ipv4_addresses()
        if addresses:
            print()
            print("  手机打开（与电脑连同一个 Wi-Fi）：")
            for address in addresses[:3]:
                print(f"    http://{address}:{port}")
        else:
            print("  没找到局域网 IP，可在命令行运行 ipconfig 查看。")
    else:
        print(f"  监听地址：  {host}:{port}")
    print()
    if ENV_API_KEY:
        print("  AI 出题：   已通过环境变量配置密钥")
    else:
        print("  AI 出题：   未配置密钥，可在网页的「AI 连接设置」里填写")
    print()
    print("  按 Ctrl+C 停止服务。")
    print(flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="你画我猜 · 本地 / 在线服务器")
    parser.add_argument("--host", default="0.0.0.0", help="监听地址，默认 0.0.0.0（手机可访问）")
    parser.add_argument("--port", type=int, default=8000, help="端口，默认 8000")
    parser.add_argument("--open", action="store_true", help="启动后自动打开电脑浏览器")
    args = parser.parse_args()

    try:
        server = Server((args.host, args.port), Handler)
    except OSError as error:
        print(f"\n启动失败：端口 {args.port} 可能被占用了。")
        print(f"可以换一个端口，例如：python server.py --port {args.port + 1}\n")
        print(f"详细信息：{error}")
        return 1

    print_banner(args.host, args.port)
    if args.open:
        threading.Timer(0.8, lambda: webbrowser.open(f"http://127.0.0.1:{args.port}")).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止。")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
