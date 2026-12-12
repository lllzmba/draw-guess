#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
在线联机模块
------------
零第三方依赖的 WebSocket 房间服务器：
  * 创建 / 加入房间、分享房间码
  * 房主配置题库、时间和轮数
  * 服务端权威计时、选词、计分
  * 画布增量同步、文字抢答
  * 断线重连、房主转移

这个模块由 server.py 加载，浏览器连接 /ws。
"""

from __future__ import annotations

import base64
import hashlib
import json
import random
import re
import secrets
import socket
import struct
import threading
import time
import uuid
from typing import Any

VERSION = "1.1.0"

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_PLAYERS = 8
MAX_ROOMS = 500
MAX_BANK = 100
MIN_BANK = 6
MAX_MESSAGE_BYTES = 256 * 1024
MAX_DRAW_POINTS = 40000
MAX_DRAW_ACTIONS = 800
PICK_SECONDS = 30
RESULT_SECONDS = 5
SKIP_RESULT_SECONDS = 3
EMPTY_ROOM_SECONDS = 30 * 60
ROOM_MAX_AGE = 6 * 60 * 60
GUESS_COOLDOWN = 0.25
CANVAS_COLORS = {
    "#20312A", "#D95135", "#C42B2B", "#E58A2B", "#D69A22",
    "#E3C84B", "#7C8C3B", "#2D7158", "#67A97E", "#79B6D9",
    "#3E7CB8", "#2F4A8A", "#8B5BB5", "#B99AD6", "#B45C86",
    "#D94A72", "#E8A0A8", "#E7B96B", "#7A5B3D", "#5B3A29",
    "#5A6670", "#9AA3A9",
}
DEFAULT_BANK = [
    "雨伞", "牙刷", "自行车", "吹风机", "红绿灯", "洗衣机", "行李箱", "闹钟", "钥匙", "眼镜",
    "篮球", "风筝", "长颈鹿", "企鹅", "章鱼", "熊猫", "蜗牛", "孔雀", "袋鼠", "螃蟹",
    "火锅", "寿司", "汉堡", "珍珠奶茶", "包子", "西瓜", "煎蛋", "烤串", "生日蛋糕", "披萨",
]


def now_ms() -> int:
    return int(time.time() * 1000)


def clean_text(value: Any, max_len: int) -> str:
    text = str(value or "")
    text = "".join(ch for ch in text if ch.isprintable() and ch not in "\r\n\t")
    return text.strip()[:max_len]


def clean_name(value: Any) -> str:
    name = clean_text(value, 10)
    return name or "玩家"


def clean_code(value: Any) -> str:
    code = re.sub(r"\D", "", str(value or ""))[:4]
    return code if len(code) == 4 else ""


def clean_token(value: Any) -> str:
    token = re.sub(r"[^a-zA-Z0-9_-]", "", str(value or ""))[:80]
    return token if len(token) >= 8 else ""


def clean_word(value: Any) -> str:
    word = clean_text(value, 12)
    word = word.strip(" \"'“”‘’「」")
    if not word or len(word) > 12:
        return ""
    if re.search(r"[，。！？、；：,.!?;:()（）【】\[\]<>/\\|]", word):
        return ""
    return word


def clean_bank(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    result: list[str] = []
    seen: set[str] = set()
    for item in raw:
        word = clean_word(item)
        if word and word not in seen and len(result) < MAX_BANK:
            seen.add(word)
            result.append(word)
    return result


def clean_config(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    seconds = raw.get("seconds", 60)
    rounds = raw.get("rounds", 2)
    try:
        seconds = int(seconds)
        rounds = int(rounds)
    except (TypeError, ValueError):
        return None
    if seconds not in (60, 90, 120):
        seconds = 60
    if rounds not in (1, 2, 3):
        rounds = 2
    bank = clean_bank(raw.get("bank", []))
    return {"seconds": seconds, "rounds": rounds, "bank": bank}


def default_config() -> dict[str, Any]:
    return {"seconds": 60, "rounds": 2, "bank": DEFAULT_BANK[:]}


def unique_player_name(room: "Room", desired: str, exclude_id: str | None = None) -> str:
    base = clean_name(desired)
    used = {
        player.name for player in room.players.values()
        if player.id != exclude_id
    }
    if base not in used:
        return base
    for index in range(2, 100):
        candidate = f"{base} {index}"
        if candidate not in used:
            return candidate
    return base + " " + secrets.token_hex(2)


class WSError(Exception):
    pass


class WSConnection:
    """最小可用的 RFC 6455 WebSocket 连接。"""

    def __init__(self, sock: socket.socket, address: tuple[str, int]):
        self.sock = sock
        self.address = address
        self.send_lock = threading.RLock()
        self.closed = False
        self.last_pong = time.time()
        self.player = None  # type: ignore[assignment]
        self.room_code: str | None = None
        self.player_id: str | None = None
        self._stop = threading.Event()
        try:
            self.sock.settimeout(45)
        except OSError:
            pass
        self._heartbeat_thread = threading.Thread(
            target=self._heartbeat_loop, daemon=True, name="ws-heartbeat"
        )
        self._heartbeat_thread.start()

    # ---------- 发送 ----------

    def send_json(self, data: dict[str, Any]) -> bool:
        try:
            payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        except (TypeError, ValueError):
            return False
        return self.send_frame(0x1, payload)

    def send_frame(self, opcode: int, payload: bytes = b"") -> bool:
        if self.closed:
            return False
        header = bytearray([0x80 | (opcode & 0x0F)])
        length = len(payload)
        if length < 126:
            header.append(length)
        elif length < 65536:
            header.append(126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(127)
            header.extend(struct.pack("!Q", length))
        try:
            with self.send_lock:
                self.sock.sendall(bytes(header) + payload)
            return True
        except OSError:
            self.close()
            return False

    def ping(self) -> None:
        self.send_frame(0x9, b"dg")

    def close(self) -> None:
        if self.closed:
            return
        self.closed = True
        self._stop.set()
        try:
            payload = struct.pack("!H", 1000)
            with self.send_lock:
                self.sock.sendall(bytes([0x88, len(payload)]) + payload)
        except OSError:
            pass
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        try:
            self.sock.close()
        except OSError:
            pass

    def _heartbeat_loop(self) -> None:
        while not self._stop.wait(20):
            if self.closed:
                return
            if time.time() - self.last_pong > 55:
                self.close()
                return
            self.ping()

    # ---------- 接收 ----------

    def _recv_exact(self, count: int) -> bytes | None:
        chunks: list[bytes] = []
        remaining = count
        while remaining > 0:
            chunk = self.sock.recv(remaining)
            if not chunk:
                return None
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)

    def _read_frame(self) -> tuple[bool, int, bytes] | None:
        first = self._recv_exact(2)
        if not first:
            return None
        byte1, byte2 = first[0], first[1]
        fin = bool(byte1 & 0x80)
        opcode = byte1 & 0x0F
        masked = bool(byte2 & 0x80)
        length = byte2 & 0x7F
        if length == 126:
            extended = self._recv_exact(2)
            if not extended:
                return None
            length = struct.unpack("!H", extended)[0]
        elif length == 127:
            extended = self._recv_exact(8)
            if not extended:
                return None
            length = struct.unpack("!Q", extended)[0]
        if length > MAX_MESSAGE_BYTES:
            raise WSError("frame too large")
        if not masked:
            raise WSError("client frame must be masked")
        mask = self._recv_exact(4)
        if not mask:
            return None
        raw = self._recv_exact(length)
        if raw is None:
            return None
        payload = bytearray(raw)
        for index in range(length):
            payload[index] ^= mask[index % 4]
        self.last_pong = time.time()
        return fin, opcode, bytes(payload)

    def recv_message(self) -> str | None:
        fragmented_opcode: int | None = None
        fragments = bytearray()

        while not self.closed:
            try:
                frame = self._read_frame()
            except socket.timeout:
                if time.time() - self.last_pong > 70:
                    self.close()
                    return None
                self.ping()
                continue
            except (OSError, WSError):
                self.close()
                return None
            if frame is None:
                self.close()
                return None

            fin, opcode, payload = frame
            if opcode == 0x8:  # close
                self.close()
                return None
            if opcode == 0x9:  # ping
                self.send_frame(0xA, payload)
                continue
            if opcode == 0xA:  # pong
                self.last_pong = time.time()
                continue
            if opcode == 0x2:  # binary
                continue

            if opcode == 0x1:
                if fin:
                    try:
                        return payload.decode("utf-8")
                    except UnicodeDecodeError:
                        raise WSError("invalid utf-8")
                fragmented_opcode = 0x1
                fragments = bytearray(payload)
                continue

            if opcode == 0x0:
                if fragmented_opcode is None:
                    raise WSError("unexpected continuation")
                fragments.extend(payload)
                if len(fragments) > MAX_MESSAGE_BYTES:
                    raise WSError("message too large")
                if fin:
                    try:
                        return bytes(fragments).decode("utf-8")
                    except UnicodeDecodeError:
                        raise WSError("invalid utf-8")
                continue

            raise WSError("unsupported opcode")
        return None


def handle_websocket(handler: Any) -> None:
    """由 server.py 的 do_GET 调用，完成握手后进入长连接。"""
    headers = handler.headers
    if headers.get("Upgrade", "").lower() != "websocket":
        handler.send_error(400, "Expected WebSocket upgrade")
        return
    key = headers.get("Sec-WebSocket-Key", "").strip()
    version = headers.get("Sec-WebSocket-Version", "").strip()
    if not key or version != "13":
        handler.send_error(400, "Invalid WebSocket handshake")
        return

    accept = base64.b64encode(
        hashlib.sha1((key + WS_GUID).encode("ascii")).digest()
    ).decode("ascii")
    response = (
        "HTTP/1.1 101 Switching Protocols\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Accept: {accept}\r\n"
        "\r\n"
    )
    try:
        handler.wfile.write(response.encode("ascii"))
        handler.wfile.flush()
    except OSError:
        return

    handler.close_connection = True
    ws = WSConnection(handler.connection, handler.client_address)
    try:
        MANAGER.handle(ws)
    finally:
        ws.close()


class Player:
    def __init__(self, name: str, token: str):
        self.id = uuid.uuid4().hex[:10]
        self.name = name
        self.token = token
        self.connected = False
        self.conn: WSConnection | None = None
        self.last_guess_at = 0.0


class Room:
    def __init__(self, code: str):
        self.code = code
        self.phase = "lobby"  # lobby / playing / finished
        self.host_id: str | None = None
        self.players: dict[str, Player] = {}
        self.config = default_config()
        self.game: dict[str, Any] | None = None
        self.lock = threading.RLock()
        self.created_at = time.time()
        self.updated_at = self.created_at
        self.empty_since: float | None = None


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[str, Room] = {}
        self.lock = threading.RLock()
        self._ticker = threading.Thread(
            target=self._tick_loop, daemon=True, name="room-ticker"
        )
        self._ticker.start()

    # ---------- 连接入口 ----------

    def handle(self, ws: WSConnection) -> None:
        try:
            while not ws.closed:
                raw = ws.recv_message()
                if raw is None:
                    break
                try:
                    message = json.loads(raw)
                except (json.JSONDecodeError, TypeError):
                    continue
                if not isinstance(message, dict):
                    continue
                try:
                    self.dispatch(ws, message)
                except WSError as error:
                    self.send_error(ws, "BAD_MESSAGE", str(error))
                except Exception:
                    self.send_error(ws, "SERVER_ERROR", "房间服务出了点问题，请重试")
        finally:
            self.disconnect(ws)

    def dispatch(self, ws: WSConnection, message: dict[str, Any]) -> None:
        message_type = str(message.get("type", ""))
        if message_type in ("create", "join"):
            self.join_room(ws, message, create=(message_type == "create"))
            return

        player, room = self.context(ws)
        if player is None or room is None:
            return

        if message_type == "config":
            self.update_config(room, player, message)
        elif message_type == "start":
            self.start_game(room, player)
        elif message_type == "choose_word":
            self.choose_word(room, player, message)
        elif message_type == "draw":
            self.handle_draw(room, player, message)
        elif message_type == "canvas_undo":
            self.canvas_undo(room, player)
        elif message_type == "canvas_clear":
            self.canvas_clear(room, player)
        elif message_type == "guess":
            self.handle_guess(room, player, message)
        elif message_type == "next":
            self.host_next(room, player)
        elif message_type == "skip":
            self.host_skip(room, player)
        elif message_type == "again":
            self.play_again(room, player)
        elif message_type == "leave":
            self.leave_room(ws)
        elif message_type == "ping":
            ws.send_json({"type": "pong", "now": now_ms()})
        else:
            self.send_error(ws, "UNKNOWN_MESSAGE", "未知操作")

    def context(self, ws: WSConnection) -> tuple[Player | None, Room | None]:
        room_code = ws.room_code
        player_id = ws.player_id
        if not room_code or not player_id:
            return None, None
        with self.lock:
            room = self.rooms.get(room_code)
        if room is None:
            return None, None
        with room.lock:
            player = room.players.get(player_id)
            if player is None or player.conn is not ws:
                return None, None
            return player, room

    # ---------- 加入 ----------

    def join_room(self, ws: WSConnection, message: dict[str, Any], create: bool) -> None:
        if ws.player_id:
            self.send_error(ws, "ALREADY_IN_ROOM", "你已经在房间里了")
            return

        name = clean_name(message.get("name"))
        token = clean_token(message.get("token")) or secrets.token_hex(16)
        room: Room | None = None

        if create:
            with self.lock:
                if len(self.rooms) >= MAX_ROOMS:
                    self.send_error(ws, "TOO_MANY_ROOMS", "房间太多了，稍后再试")
                    return
                code = self._new_code_locked()
                room = Room(code)
                initial = clean_config(message.get("config"))
                if initial is not None:
                    room.config = initial
                self.rooms[code] = room
        else:
            code = clean_code(message.get("room"))
            if not code:
                self.send_error(ws, "BAD_ROOM", "请输入 4 位房间码")
                return
            with self.lock:
                room = self.rooms.get(code)
            if room is None:
                self.send_error(ws, "ROOM_NOT_FOUND", "房间不存在，检查一下房间码")
                return

        assert room is not None
        with room.lock:
            existing = next(
                (p for p in room.players.values() if p.token == token), None
            )
            if existing is not None:
                player = existing
                old_conn = player.conn
                if old_conn is not None and old_conn is not ws:
                    old_conn.player = None
                    old_conn.close()
                player.conn = ws
                player.connected = True
                if name and name != player.name:
                    player.name = unique_player_name(room, name, exclude_id=player.id)
            else:
                if room.phase != "lobby":
                    self.send_error(ws, "ROOM_PLAYING", "这局已经开始了，等下一局再加入吧")
                    return
                if len(room.players) >= MAX_PLAYERS:
                    self.send_error(ws, "ROOM_FULL", "房间已满（最多 8 人）")
                    return
                player = Player(unique_player_name(room, name), token)
                player.conn = ws
                player.connected = True
                room.players[player.id] = player

            ws.room_code = room.code
            ws.player_id = player.id
            ws.player = player

            connected_others = [
                p for p in room.players.values()
                if p.connected and p.id != player.id
            ]
            host = room.players.get(room.host_id) if room.host_id else None
            if room.host_id is None or (not connected_others and (host is None or not host.connected)):
                room.host_id = player.id

            room.updated_at = time.time()
            room.empty_since = None
            self._resume_if_drawer(room, player)
            self.broadcast_state(room, canvas_for_player=player.id)

    def leave_room(self, ws: WSConnection) -> None:
        ws.send_json({"type": "left", "reason": "left"})
        ws.close()

    # ---------- 配置与开局 ----------

    def update_config(self, room: Room, player: Player, message: dict[str, Any]) -> None:
        with room.lock:
            if room.host_id != player.id:
                self.send_error(player.conn, "NOT_HOST", "只有房主可以修改设置")
                return
            if room.phase != "lobby":
                self.send_error(player.conn, "NOT_LOBBY", "游戏开始后不能修改题库")
                return
            config = clean_config(message.get("config"))
            if config is None:
                self.send_error(player.conn, "BAD_CONFIG", "配置格式不正确")
                return
            room.config = config
            room.updated_at = time.time()
            self.broadcast_state(room)

    def start_game(self, room: Room, player: Player) -> None:
        with room.lock:
            if room.host_id != player.id:
                self.send_error(player.conn, "NOT_HOST", "只有房主可以开始游戏")
                return
            if room.phase != "lobby":
                self.send_error(player.conn, "ALREADY_STARTED", "游戏已经开始了")
                return
            connected = [p for p in room.players.values() if p.connected]
            if len(connected) < 2:
                self.send_error(player.conn, "NEED_PLAYERS", "至少需要 2 位在线玩家")
                return
            if len(room.config["bank"]) < MIN_BANK:
                self.send_error(player.conn, "NEED_WORDS", f"题库至少需要 {MIN_BANK} 个词")
                return

            all_players = list(room.players.values())
            if not all_players:
                return
            order: list[str] = []
            for _ in range(room.config["rounds"]):
                order.extend(p.id for p in all_players)
            room.phase = "playing"
            room.game = {
                "phase": "choosing",
                "order": order,
                "turn_index": 0,
                "scores": {p.id: 0 for p in all_players},
                "drawer_id": None,
                "options": [],
                "word": None,
                "used_words": set(),
                "pick_ends_at": None,
                "ends_at": None,
                "paused": False,
                "paused_remaining": 0,
                "pick_paused_remaining": 0,
                "next_at": None,
                "result": None,
                "guesses": [],
                "canvas": {"actions": [], "current": None, "point_count": 0},
            }
            self._begin_turn(room)
            if room.phase == "playing":
                self.broadcast_state(room)

    # ---------- 回合 ----------

    def _begin_turn(self, room: Room) -> None:
        game = room.game
        if game is None:
            return
        order: list[str] = game["order"]
        while game["turn_index"] < len(order):
            player = room.players.get(order[game["turn_index"]])
            if player is not None and player.connected:
                break
            game["turn_index"] += 1
        if game["turn_index"] >= len(order):
            self._finish_game(room)
            return

        drawer_id = order[game["turn_index"]]
        bank: list[str] = room.config["bank"]
        used: set[str] = game["used_words"]
        available = [word for word in bank if word not in used]
        if len(available) < min(3, len(bank)):
            used.clear()
            available = bank[:]
        options = random.sample(available, min(3, len(available)))
        game.update({
            "phase": "choosing",
            "drawer_id": drawer_id,
            "options": options,
            "word": None,
            "pick_ends_at": now_ms() + PICK_SECONDS * 1000,
            "ends_at": None,
            "paused": False,
            "paused_remaining": 0,
            "pick_paused_remaining": 0,
            "next_at": None,
            "result": None,
            "guesses": [],
            "canvas": {"actions": [], "current": None, "point_count": 0},
        })
        room.updated_at = time.time()

    def choose_word(self, room: Room, player: Player, message: dict[str, Any]) -> None:
        with room.lock:
            game = room.game
            if not game or room.phase != "playing" or game["phase"] != "choosing":
                return
            if game["drawer_id"] != player.id:
                self.send_error(player.conn, "NOT_DRAWER", "只有画手可以选词")
                return
            if game["paused"]:
                self.send_error(player.conn, "PAUSED", "连接恢复后再选词")
                return
            try:
                index = int(message.get("index", -1))
            except (TypeError, ValueError):
                index = -1
            options: list[str] = game["options"]
            if index < 0 or index >= len(options):
                self.send_error(player.conn, "BAD_WORD", "这个词不在选项里")
                return
            self._start_drawing(room, options[index])

    def _start_drawing(self, room: Room, word: str) -> None:
        game = room.game
        if not game:
            return
        game["word"] = word
        game["used_words"].add(word)
        game["phase"] = "drawing"
        game["pick_ends_at"] = None
        game["pick_paused_remaining"] = 0
        game["ends_at"] = now_ms() + room.config["seconds"] * 1000
        game["paused"] = False
        game["paused_remaining"] = 0
        game["guesses"] = []
        game["canvas"] = {"actions": [], "current": None, "point_count": 0}
        room.updated_at = time.time()
        self.broadcast_state(room)

    def _finish_turn(
        self,
        room: Room,
        outcome: str,
        guesser: Player | None = None,
    ) -> None:
        game = room.game
        if not game or game["phase"] not in ("choosing", "drawing"):
            return
        drawer_points = 0
        guesser_points = 0
        if outcome == "correct" and guesser is not None:
            drawer_points = 1
            guesser_points = 2
            game["scores"][game["drawer_id"]] = game["scores"].get(game["drawer_id"], 0) + drawer_points
            game["scores"][guesser.id] = game["scores"].get(guesser.id, 0) + guesser_points

        word = game.get("word")
        result = {
            "outcome": outcome,
            "word": word,
            "guesserId": guesser.id if guesser else None,
            "guesserName": guesser.name if guesser else None,
            "drawerPoints": drawer_points,
            "guesserPoints": guesser_points,
        }
        game["phase"] = "result"
        game["result"] = result
        game["ends_at"] = None
        game["pick_ends_at"] = None
        game["paused"] = False
        game["paused_remaining"] = 0
        game["pick_paused_remaining"] = 0
        game["next_at"] = now_ms() + (
            RESULT_SECONDS * 1000 if outcome != "skipped" else SKIP_RESULT_SECONDS * 1000
        )
        room.updated_at = time.time()
        self.broadcast_state(room)

    def _advance_turn(self, room: Room) -> None:
        game = room.game
        if not game:
            return
        game["next_at"] = None
        game["turn_index"] += 1
        if game["turn_index"] >= len(game["order"]):
            self._finish_game(room)
            return
        self._begin_turn(room)
        if room.phase == "playing":
            self.broadcast_state(room)

    def _finish_game(self, room: Room) -> None:
        game = room.game
        if not game:
            return
        game["phase"] = "finished"
        game["ends_at"] = None
        game["pick_ends_at"] = None
        game["next_at"] = None
        game["paused"] = False
        room.phase = "finished"
        room.updated_at = time.time()
        self.broadcast_state(room)

    def host_next(self, room: Room, player: Player) -> None:
        with room.lock:
            if room.host_id != player.id:
                self.send_error(player.conn, "NOT_HOST", "只有房主可以操作")
                return
            game = room.game
            if not game or game["phase"] != "result":
                return
            self._advance_turn(room)

    def host_skip(self, room: Room, player: Player) -> None:
        with room.lock:
            if room.host_id != player.id:
                self.send_error(player.conn, "NOT_HOST", "只有房主可以跳过")
                return
            game = room.game
            if not game or game["phase"] not in ("choosing", "drawing"):
                return
            self._finish_turn(room, "skipped")

    def play_again(self, room: Room, player: Player) -> None:
        with room.lock:
            if room.host_id != player.id:
                self.send_error(player.conn, "NOT_HOST", "只有房主可以再来一局")
                return
            if room.phase != "finished":
                return
            room.phase = "lobby"
            room.game = None
            room.updated_at = time.time()
            self.broadcast_state(room)

    # ---------- 画布 ----------

    def handle_draw(self, room: Room, player: Player, message: dict[str, Any]) -> None:
        with room.lock:
            game = room.game
            if not game or room.phase != "playing" or game["phase"] != "drawing":
                return
            if game["drawer_id"] != player.id or game["paused"]:
                return
            canvas = game["canvas"]
            stroke_id = str(message.get("strokeId", ""))[:40]
            if not stroke_id:
                return
            try:
                points_raw = message.get("points", [])
                if not isinstance(points_raw, list):
                    return
                points: list[list[float]] = []
                for item in points_raw[:256]:
                    if not isinstance(item, (list, tuple)) or len(item) < 2:
                        continue
                    x = float(item[0])
                    y = float(item[1])
                    if not (0 <= x <= 1 and 0 <= y <= 1):
                        continue
                    points.append([round(x, 4), round(y, 4)])
                if not points and not message.get("start") and not message.get("end"):
                    return
                color = str(message.get("color", "#20312A")).upper()
                if color not in CANVAS_COLORS:
                    color = "#20312A"
                try:
                    size = int(message.get("size", 7))
                except (TypeError, ValueError):
                    size = 7
                size = max(2, min(20, size))
                erase = bool(message.get("erase"))
                start = bool(message.get("start"))
                end = bool(message.get("end"))

                if start:
                    if len(canvas["actions"]) >= MAX_DRAW_ACTIONS:
                        return
                    action = {
                        "type": "stroke",
                        "id": stroke_id,
                        "color": color,
                        "size": size,
                        "erase": erase,
                        "points": [],
                    }
                    canvas["actions"].append(action)
                    canvas["current"] = action
                action = canvas.get("current")
                if action is None or action.get("id") != stroke_id:
                    if not start:
                        return
                    action = canvas["actions"][-1]

                room_left = MAX_DRAW_POINTS - int(canvas.get("point_count", 0))
                if room_left <= 0:
                    return
                added = points[:room_left]
                if added:
                    action["points"].extend(added)
                    canvas["point_count"] = int(canvas.get("point_count", 0)) + len(added)

                if end:
                    if canvas.get("current") is action:
                        canvas["current"] = None

                self.broadcast(
                    room,
                    {
                        "type": "draw",
                        "turnIndex": game["turn_index"],
                        "strokeId": stroke_id,
                        "color": color,
                        "size": size,
                        "erase": erase,
                        "start": start,
                        "end": end,
                        "points": added,
                    },
                    exclude=player.conn,
                )
            except (TypeError, ValueError):
                return

    def canvas_undo(self, room: Room, player: Player) -> None:
        with room.lock:
            game = room.game
            if not game or game["phase"] != "drawing" or game["drawer_id"] != player.id:
                return
            actions = game["canvas"]["actions"]
            if actions:
                removed = actions.pop()
                if removed.get("type") == "stroke":
                    game["canvas"]["point_count"] = max(
                        0,
                        int(game["canvas"].get("point_count", 0)) - len(removed.get("points", [])),
                    )
                game["canvas"]["current"] = None
                self.broadcast(
                    room,
                    {
                        "type": "canvas",
                        "turnIndex": game["turn_index"],
                        "actions": actions,
                    },
                )

    def canvas_clear(self, room: Room, player: Player) -> None:
        with room.lock:
            game = room.game
            if not game or game["phase"] != "drawing" or game["drawer_id"] != player.id:
                return
            game["canvas"]["actions"].append({"type": "clear"})
            game["canvas"]["current"] = None
            if len(game["canvas"]["actions"]) > MAX_DRAW_ACTIONS + 50:
                game["canvas"]["actions"] = [{"type": "clear"}]
                game["canvas"]["point_count"] = 0
            self.broadcast(
                room,
                {
                    "type": "canvas",
                    "turnIndex": game["turn_index"],
                    "actions": game["canvas"]["actions"],
                },
            )

    # ---------- 抢答 ----------

    def handle_guess(self, room: Room, player: Player, message: dict[str, Any]) -> None:
        with room.lock:
            game = room.game
            if not game or room.phase != "playing" or game["phase"] != "drawing":
                return
            if game["drawer_id"] == player.id or game["paused"]:
                return
            text = clean_text(message.get("text"), 30)
            if not text:
                return

            def normalize(value: str) -> str:
                return re.sub(r"[\s，。！？、；：,.!?;:（）()【】\[\]\"'“”‘’]", "", value).lower()

            correct = normalize(text) == normalize(str(game.get("word") or ""))
            current = time.time()
            # 正确答案永远不因冷却时间被忽略；错误答案做一个轻量的防刷屏限制。
            if not correct and current - player.last_guess_at < GUESS_COOLDOWN:
                return
            player.last_guess_at = current
            guess = {
                "playerId": player.id,
                "name": player.name,
                "text": text,
                "correct": correct,
                "at": now_ms(),
            }
            game["guesses"].append(guess)
            if len(game["guesses"]) > 30:
                game["guesses"] = game["guesses"][-30:]
            self.broadcast(
                room,
                {"type": "guess", "turnIndex": game["turn_index"], "guess": guess},
            )
            if correct:
                self._finish_turn(room, "correct", player)

    # ---------- 状态与广播 ----------

    def broadcast(
        self,
        room: Room,
        payload: dict[str, Any],
        exclude: WSConnection | None = None,
    ) -> None:
        for player in list(room.players.values()):
            if not player.connected or player.conn is None or player.conn is exclude:
                continue
            player.conn.send_json(payload)

    def broadcast_state(
        self,
        room: Room,
        canvas_for_player: str | None = None,
        exclude: WSConnection | None = None,
    ) -> None:
        for player in list(room.players.values()):
            if not player.connected or player.conn is None or player.conn is exclude:
                continue
            include_canvas = player.id == canvas_for_player
            player.conn.send_json(self.build_state(room, player, include_canvas))

    def send_state(self, room: Room, player: Player, include_canvas: bool = False) -> None:
        if player.conn is not None and player.connected:
            player.conn.send_json(self.build_state(room, player, include_canvas))

    def build_state(
        self, room: Room, viewer: Player, include_canvas: bool = False
    ) -> dict[str, Any]:
        game = room.game
        return {
            "type": "state",
            "room": {
                "code": room.code,
                "phase": room.phase,
                "hostId": room.host_id,
                "players": [
                    {
                        "id": p.id,
                        "name": p.name,
                        "connected": p.connected,
                    }
                    for p in room.players.values()
                ],
                "config": {
                    "seconds": room.config["seconds"],
                    "rounds": room.config["rounds"],
                    "bank": room.config["bank"],
                },
            },
            "game": self._serialize_game(room, viewer, include_canvas) if game else None,
            "you": {
                "id": viewer.id,
                "name": viewer.name,
                "isHost": room.host_id == viewer.id,
                "isDrawer": bool(game and game.get("drawer_id") == viewer.id),
            },
            "serverNow": now_ms(),
        }

    def _serialize_game(
        self, room: Room, viewer: Player, include_canvas: bool
    ) -> dict[str, Any]:
        game = room.game
        assert game is not None
        order: list[str] = game["order"]
        player_count = max(1, len(room.players))
        turn_index = int(game["turn_index"])
        phase = game["phase"]
        is_drawer = game.get("drawer_id") == viewer.id

        data: dict[str, Any] = {
            "phase": phase,
            "turnIndex": turn_index,
            "totalTurns": len(order),
            "round": turn_index // player_count + 1,
            "drawerId": game.get("drawer_id"),
            "scores": game.get("scores", {}),
            "endsAt": game.get("ends_at"),
            "pickEndsAt": game.get("pick_ends_at"),
            "nextAt": game.get("next_at"),
            "paused": bool(game.get("paused")),
            "pausedRemaining": (
                game.get("paused_remaining")
                if phase == "drawing"
                else game.get("pick_paused_remaining")
            ) if game.get("paused") else None,
            "serverNow": now_ms(),
            "guesses": game.get("guesses", [])[-12:],
            "result": game.get("result"),
            "options": [],
            "yourWord": None,
            "word": None,
        }
        if phase == "choosing" and is_drawer:
            data["options"] = game.get("options", [])
        if is_drawer and phase in ("choosing", "drawing"):
            data["yourWord"] = game.get("word")
        if phase in ("result", "finished"):
            data["word"] = game.get("word")
        if include_canvas and phase in ("drawing", "result"):
            data["canvas"] = game.get("canvas", {}).get("actions", [])
        return data

    # ---------- 连接断开 / 房主 ----------

    def disconnect(self, ws: WSConnection) -> None:
        room_code = ws.room_code
        player_id = ws.player_id
        if not room_code or not player_id:
            return
        with self.lock:
            room = self.rooms.get(room_code)
        if room is None:
            return
        with room.lock:
            player = room.players.get(player_id)
            if player is None or player.conn is not ws:
                return
            player.conn = None
            player.connected = False
            ws.room_code = None
            ws.player_id = None
            room.updated_at = time.time()

            if room.host_id == player.id:
                room.host_id = self._pick_host(room)

            game = room.game
            if game and game.get("drawer_id") == player.id:
                if game.get("phase") == "drawing" and game.get("ends_at"):
                    remaining = max(0, int(game["ends_at"]) - now_ms())
                    game["paused_remaining"] = remaining
                    game["ends_at"] = None
                    game["paused"] = True
                elif game.get("phase") == "choosing" and game.get("pick_ends_at"):
                    remaining = max(0, int(game["pick_ends_at"]) - now_ms())
                    game["pick_paused_remaining"] = remaining
                    game["pick_ends_at"] = None
                    game["paused"] = True

            if not any(p.connected for p in room.players.values()):
                room.empty_since = time.time()
            self.broadcast_state(room)

    def _pick_host(self, room: Room) -> str | None:
        for player in room.players.values():
            if player.connected:
                return player.id
        return None

    def _resume_if_drawer(self, room: Room, player: Player) -> None:
        game = room.game
        if not game or game.get("drawer_id") != player.id or not game.get("paused"):
            return
        if game.get("phase") == "drawing":
            remaining = max(1000, int(game.get("paused_remaining") or 30000))
            game["ends_at"] = now_ms() + remaining
            game["paused"] = False
            game["paused_remaining"] = 0
        elif game.get("phase") == "choosing":
            remaining = max(1000, int(game.get("pick_paused_remaining") or 30000))
            game["pick_ends_at"] = now_ms() + remaining
            game["paused"] = False
            game["pick_paused_remaining"] = 0

    # ---------- 定时器 ----------

    def _tick_loop(self) -> None:
        while True:
            time.sleep(0.35)
            try:
                self._tick_once()
            except Exception:
                # 定时器不能因为单个房间异常而停止
                continue

    def _tick_once(self) -> None:
        with self.lock:
            rooms = list(self.rooms.values())
        remove_codes: list[str] = []
        for room in rooms:
            with room.lock:
                current = time.time()
                if not any(p.connected for p in room.players.values()):
                    if room.empty_since is None:
                        room.empty_since = current
                    elif current - room.empty_since > EMPTY_ROOM_SECONDS:
                        remove_codes.append(room.code)
                        continue
                else:
                    room.empty_since = None

                if current - room.created_at > ROOM_MAX_AGE:
                    remove_codes.append(room.code)
                    continue

                game = room.game
                if room.phase == "playing" and game:
                    changed = False
                    if game["phase"] == "choosing" and game.get("pick_ends_at"):
                        if now_ms() >= int(game["pick_ends_at"]):
                            options: list[str] = game.get("options", [])
                            if options:
                                self._start_drawing(room, random.choice(options))
                            changed = True
                    elif game["phase"] == "drawing" and game.get("ends_at"):
                        if now_ms() >= int(game["ends_at"]):
                            self._finish_turn(room, "timeout")
                            changed = True
                    elif game["phase"] == "result" and game.get("next_at"):
                        if now_ms() >= int(game["next_at"]):
                            self._advance_turn(room)
                            changed = True
                    # 状态由对应方法广播；这里不重复广播
                    _ = changed

        if remove_codes:
            with self.lock:
                for code in remove_codes:
                    self.rooms.pop(code, None)

    # ---------- 工具 ----------

    def _new_code_locked(self) -> str:
        for _ in range(200):
            code = str(random.randint(1000, 9999))
            if code not in self.rooms:
                return code
        code = str(random.randint(1000, 9999))
        while code in self.rooms:
            code = str(random.randint(1000, 9999))
        return code

    def send_error(
        self, ws: WSConnection | None, code: str, message: str
    ) -> None:
        if ws is not None and not ws.closed:
            ws.send_json({"type": "error", "code": code, "message": message})


MANAGER = RoomManager()
