#!/usr/bin/env python3
"""Headless-browser smoke tests for Scale Studio.

Usage:
    python3 tests/smoke.py            # interactions + accessibility checks
    python3 tests/smoke.py --shots    # also save screenshots to .qa/shots/

Requires Python 3.10+, the `websockets` package, and a Chromium binary.
Set CHROME_BIN to override the browser path.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import contextlib
import glob
import json
import os
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

try:
    import websockets
except ImportError:  # pragma: no cover
    print("FAIL  smoke: the Python package 'websockets' is required (pip install websockets)")
    sys.exit(2)

ROOT = Path(__file__).resolve().parent.parent
SHOTS_DIR = ROOT / ".qa" / "shots"
DEFAULT_CHROME = "/home/suman/.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell"


def find_chrome() -> str:
    candidates = []
    if os.environ.get("CHROME_BIN"):
        candidates.append(os.environ["CHROME_BIN"])
    candidates.append(DEFAULT_CHROME)
    candidates.extend(sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell"))))
    candidates.extend(sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome"))))
    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable"):
        found = shutil.which(name)
        if found:
            candidates.append(found)
    for candidate in candidates:
        if candidate and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    raise FileNotFoundError("No Chromium binary found. Set CHROME_BIN.")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def local_opener():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


def http_json(url: str, timeout: float = 1.0):
    req = urllib.request.Request(url)
    with local_opener().open(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def http_text(url: str, timeout: float = 1.0) -> str:
    req = urllib.request.Request(url)
    with local_opener().open(req, timeout=timeout) as response:
        return response.read().decode("utf-8", "replace")


class SmokeFailure(Exception):
    pass


class Cdp:
    """Minimal Chrome DevTools Protocol client with a background reader."""

    def __init__(self, ws, on_event):
        self.ws = ws
        self.on_event = on_event
        self._id = 0
        self._pending = {}
        self._reader_task = None

    def start(self):
        self._reader_task = asyncio.create_task(self._reader())

    async def _reader(self):
        try:
            async for raw in self.ws:
                message = json.loads(raw)
                if "id" in message:
                    future = self._pending.pop(message["id"], None)
                    if future and not future.done():
                        future.set_result(message)
                else:
                    try:
                        self.on_event(message)
                    except Exception as exc:  # an event handler bug should not kill the reader
                        print(f"WARN  event handler error: {exc}")
        except Exception as exc:  # connection closed
            for future in list(self._pending.values()):
                if not future.done():
                    future.set_exception(RuntimeError(f"CDP connection closed: {exc}"))

    async def call(self, method: str, params: dict | None = None, timeout: float = 20.0):
        self._id += 1
        message_id = self._id
        future = asyncio.get_running_loop().create_future()
        self._pending[message_id] = future
        await self.ws.send(json.dumps({"id": message_id, "method": method, "params": params or {}}))
        message = await asyncio.wait_for(future, timeout)
        if "error" in message:
            raise RuntimeError(f"{method}: {message['error'].get('message', 'unknown CDP error')}")
        return message.get("result", {})

    async def close(self):
        task = self._reader_task
        self._reader_task = None
        if task and not task.done():
            task.cancel()
        with contextlib.suppress(Exception):
            await self.ws.close()
        if task:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task


class Smoke:
    def __init__(self, cdp: Cdp, base_url: str, shots: bool = False):
        self.cdp = cdp
        self.base_url = base_url
        self.origin = "/".join(base_url.split("/")[:3])
        self.with_shots = shots
        self.lessons = []
        self.passed = 0
        self.failed = 0
        self.failures = []
        self.console_errors = []
        self.external_requests = []
        self._error_mark = 0
        self._external_mark = 0
        self._fresh = 0
        self.shot_files = []

    # ── Reporting ───────────────────────────────────────────────────────────
    def check(self, condition, name: str, detail: str = "") -> bool:
        ok = bool(condition)
        if ok:
            self.passed += 1
            print(f"PASS  {name}")
        else:
            self.failed += 1
            self.failures.append(name)
            suffix = f" — {detail}" if detail else ""
            print(f"FAIL  {name}{suffix}")
        return ok

    def check_equal(self, actual, expected, name: str) -> bool:
        return self.check(actual == expected, name, f"expected {expected!r}, got {actual!r}")

    def check_contains(self, haystack, needle, name: str) -> bool:
        return self.check(needle in (haystack or ""), name, f"expected to find {needle!r} in {haystack!r}")

    def section(self, title: str):
        print(f"\n── {title} ──")

    def clean_errors(self, label: str) -> bool:
        new = self.console_errors[self._error_mark:]
        self._error_mark = len(self.console_errors)
        return self.check(not new, f"{label}: no console errors or exceptions", "; ".join(new[:4]))

    # ── CDP event handling ──────────────────────────────────────────────────
    def on_event(self, message: dict):
        method = message.get("method", "")
        params = message.get("params", {})
        if method == "Runtime.exceptionThrown":
            details = params.get("exceptionDetails", {})
            exception = details.get("exception", {}) or {}
            text = exception.get("description") or details.get("text") or "uncaught exception"
            self.console_errors.append(f"exception: {text}")
        elif method == "Runtime.consoleAPICalled" and params.get("type") == "error":
            parts = []
            for arg in params.get("args", []):
                parts.append(str(arg.get("value", arg.get("description", arg.get("type", "")))))
            self.console_errors.append("console.error: " + " ".join(parts))
        elif method == "Log.entryAdded":
            entry = params.get("entry", {})
            if entry.get("level") == "error":
                self.console_errors.append(f"log error: {entry.get('text', '')} {entry.get('url', '')}".strip())
        elif method == "Network.requestWillBeSent":
            url = params.get("request", {}).get("url", "")
            if url.startswith(("http://", "https://")) and not url.startswith(self.origin):
                self.external_requests.append(url)

    # ── JS helpers ──────────────────────────────────────────────────────────
    async def js(self, expression: str, await_promise: bool = True):
        result = await self.cdp.call("Runtime.evaluate", {
            "expression": expression,
            "returnByValue": True,
            "awaitPromise": await_promise,
            "userGesture": True,
        })
        if "exceptionDetails" in result:
            details = result["exceptionDetails"]
            text = (details.get("exception") or {}).get("description") or details.get("text") or "JS evaluation failed"
            raise RuntimeError(f"JS error: {text}")
        return result.get("result", {}).get("value")

    async def wait_js(self, expression: str, timeout: float = 6.0, interval: float = 0.05) -> bool:
        deadline = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < deadline:
            try:
                if await self.js(expression):
                    return True
            except Exception:
                pass
            await asyncio.sleep(interval)
        return False

    async def wait_for(self, expression: str, name: str, timeout: float = 6.0) -> bool:
        ok = await self.wait_js(expression, timeout=timeout)
        return self.check(ok, name, f"condition never became true: {expression[:140]}")

    async def text(self, selector: str):
        return await self.js(
            "(() => { const node = document.querySelector(" + json.dumps(selector) + "); return node ? node.textContent.replace(/\\s+/g, ' ').trim() : null; })()"
        )

    async def attr(self, selector: str, name: str):
        return await self.js(
            "(() => { const node = document.querySelector(" + json.dumps(selector) + "); return node ? node.getAttribute(" + json.dumps(name) + ") : null; })()"
        )

    async def count(self, selector: str) -> int:
        return int(await self.js(f"document.querySelectorAll({json.dumps(selector)}).length"))

    # ── Navigation ──────────────────────────────────────────────────────────
    async def load(self, hash_fragment: str = "", fresh: bool = True, timeout: float = 10.0) -> bool:
        self._fresh += 1
        search = f"?fresh={self._fresh}" if fresh else ""
        url = f"{self.base_url}/{search}{hash_fragment}"
        result = await self.cdp.call("Page.navigate", {"url": url})
        if result.get("errorText"):
            self.check(False, f"navigate to {url}", result["errorText"])
            return False
        ready = await self.wait_js(
            "location.origin === " + json.dumps(self.origin) + " && location.search === " + json.dumps(search)
            + " && document.readyState === 'complete' && Boolean(document.getElementById('app') && document.getElementById('app').firstElementChild)",
            timeout=timeout,
        )
        if not ready:
            self.check(False, f"page loads ({url})", "app never rendered")
            return False
        return True

    async def reload(self, timeout: float = 10.0) -> bool:
        marker = f"reload_{time.time_ns()}"
        with contextlib.suppress(Exception):
            await self.js(f"window.__reloadMarker = {json.dumps(marker)}")
        await self.cdp.call("Page.reload", {"ignoreCache": True})
        return await self.wait_js(
            f"window.__reloadMarker !== {json.dumps(marker)} && document.readyState === 'complete' "
            "&& Boolean(document.getElementById('app') && document.getElementById('app').firstElementChild)",
            timeout=timeout,
        )

    async def set_viewport(self, width: int, height: int, mobile: bool = False):
        await self.cdp.call("Emulation.setDeviceMetricsOverride", {
            "width": width,
            "height": height,
            "deviceScaleFactor": 1,
            "mobile": mobile,
        })
        await asyncio.sleep(0.08)

    # ── Input helpers ───────────────────────────────────────────────────────
    async def click(self, selector: str, index: int = 0, pause: float = 0.07):
        probe = await self.js(
            "(async () => {"
            " const list = document.querySelectorAll(" + json.dumps(selector) + ");"
            " const el = list[" + str(index) + "];"
            " if (!el) return { error: 'not found', count: list.length };"
            " el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });"
            " await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));"
            " const r = el.getBoundingClientRect();"
            " const x = r.left + r.width / 2, y = r.top + r.height / 2;"
            " const top = document.elementFromPoint(x, y);"
            " const cls = (n) => n ? (typeof n.className === 'string' ? n.className : (n.className && n.className.baseVal) || '') : '';"
            " return { x, y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, count: list.length,"
            "   hit: Boolean(top && (top === el || el.contains(top) || top.contains(el))), top: top ? top.tagName + '.' + cls(top) : null };"
            "})()"
        )
        if not probe or probe.get("error"):
            raise SmokeFailure(f"click({selector}): element not found ({probe})")
        if probe["w"] <= 0 or probe["h"] <= 0:
            raise SmokeFailure(f"click({selector}): element has no box")
        if not probe["hit"]:
            raise SmokeFailure(f"click({selector}): covered by {probe.get('top')} at ({probe['x']:.1f}, {probe['y']:.1f})")
        if not (0 <= probe["x"] <= probe["vw"] and 0 <= probe["y"] <= probe["vh"]):
            raise SmokeFailure(f"click({selector}): centre ({probe['x']:.1f}, {probe['y']:.1f}) is outside the viewport {probe['vw']}x{probe['vh']}")
        x, y = probe["x"], probe["y"]
        await self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
        await self.cdp.call("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "buttons": 1, "clickCount": 1})
        await self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "buttons": 0, "clickCount": 1})
        await asyncio.sleep(pause)

    async def click_at(self, x: float, y: float, pause: float = 0.07):
        await self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
        await self.cdp.call("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "buttons": 1, "clickCount": 1})
        await self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "buttons": 0, "clickCount": 1})
        await asyncio.sleep(pause)

    async def press(self, key: str, code: str = "", vk: int = 0, modifiers: int = 0, pause: float = 0.06):
        payload = {"key": key, "code": code, "windowsVirtualKeyCode": vk, "nativeVirtualKeyCode": vk, "modifiers": modifiers}
        await self.cdp.call("Input.dispatchKeyEvent", {"type": "rawKeyDown", **payload})
        await self.cdp.call("Input.dispatchKeyEvent", {"type": "keyUp", **payload})
        await asyncio.sleep(pause)

    async def press_tab(self, shift: bool = False, pause: float = 0.06):
        modifiers = 8 if shift else 0
        payload = {"key": "Tab", "code": "Tab", "windowsVirtualKeyCode": 9, "nativeVirtualKeyCode": 9, "modifiers": modifiers}
        await self.cdp.call("Input.dispatchKeyEvent", {"type": "rawKeyDown", **payload})
        await self.cdp.call("Input.dispatchKeyEvent", {"type": "keyUp", **payload})
        await asyncio.sleep(pause)

    async def insert_text(self, text: str, pause: float = 0.08):
        await self.cdp.call("Input.insertText", {"text": text})
        await asyncio.sleep(pause)

    async def clear_search_input(self):
        await self.js(
            "(() => { const input = document.getElementById('searchInput'); if (!input) return false;"
            " input.focus(); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()"
        )
        await asyncio.sleep(0.05)

    async def active_id(self):
        return await self.js("document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null")

    async def no_horizontal_overflow(self, label: str, width: int | None = None):
        data = await self.js(
            "({ sw: document.documentElement.scrollWidth, bsw: document.body ? document.body.scrollWidth : 0, iw: window.innerWidth })"
        )
        limit = (width if width is not None else data["iw"]) + 1
        return self.check(data["sw"] <= limit and data["bsw"] <= limit, f"{label}: no horizontal overflow",
                          f"scrollWidth {data['sw']}/{data['bsw']} vs viewport {data['iw']}")

    # ── Test: initial load ──────────────────────────────────────────────────
    async def test_initial(self):
        self.section("Initial load, default route and shell")
        await self.cdp.call("Emulation.setEmulatedMedia", {"features": [
            {"name": "prefers-color-scheme", "value": "light"},
            {"name": "prefers-reduced-motion", "value": "no-preference"},
        ]})
        await self.set_viewport(1440, 900)
        await self.load("", fresh=False)
        await self.wait_js("Boolean(document.querySelector('.lesson-view'))")

        self.check_equal(await self.js("location.hash"), "#/course/one-server-to-many/1", "root redirects to first lesson and step")
        self.check_equal(await self.text("#lessonView h1"), "One Server to Many", "lesson h1 shows the lesson title")
        self.check_equal(await self.text("#stepTitle"), "One box is a fine start", "step panel shows step 1 title")
        self.check_equal(await self.text("#stepEyebrow"), "Step 1 of 6", "step eyebrow shows step position")
        self.check_equal(await self.text("#progressText"), "0 of 8 complete", "fresh profile starts at 0 of 8 complete")
        self.check_equal(await self.js("document.documentElement.getAttribute('data-theme')"), "light", "light theme is the default under a light preference")
        self.check_equal(await self.text("#searchKbd"), "Ctrl K", "search shortcut hint matches the platform")
        svg_label = await self.attr("#stageFrame svg", "aria-label")
        self.check(svg_label and "Diagram: Scaling a stateless app tier." in svg_label and "Step 1 of 6: One box is a fine start" in svg_label,
                   "SVG exposes a role=img label with diagram and step title", str(svg_label))
        self.check_equal(await self.attr("#stageFrame svg", "role"), "img", "SVG stage has role=img")
        self.check_equal(await self.count("#stageFrame svg .diagram-node"), 7, "all seven nodes exist in the first diagram (dimmed until relevant)")
        self.check_equal(await self.text("#stepStrip .strip-step.is-current .strip-short"), "One box", "step strip marks the current step")
        self.check_equal(await self.attr("#stepStrip .strip-step.is-current", "aria-current"), "step", "current strip button uses aria-current=step")
        self.check_equal(await self.text("#tabCourse"), "Course", "Course tab label")
        self.check(await self.js("document.getElementById('tabCourse').getAttribute('aria-current') === 'page'"), "Course tab is marked as the current page")
        self.check_equal(await self.attr(".side-lesson.is-active", "aria-current"), "true", "active sidebar lesson uses aria-current=true so page stays on the tab")
        self.check(await self.js("Boolean(document.querySelector('header.topbar')) && Boolean(document.querySelector('main#main')) && Boolean(document.querySelector('main#main').closest('.course-layout')) && Boolean(document.querySelector('aside.sidebar')) && Boolean(document.querySelector('footer.site-footer'))"),
                   "header, nav, aside, main and footer landmarks exist")
        self.check(await self.js("Boolean(document.getElementById('skipLink')) && document.body.firstElementChild.id === 'skipLink'"), "skip link is the first focusable element")
        self.clean_errors("initial load")

        self.lessons = await self.js(
            "(async () => { const m = await import('./js/lessons.js'); return m.lessons.map((l) => ({"
            " id: l.id, title: l.title, nodes: l.diagram.nodes.length, steps: l.steps.map((s) => ({"
            " title: s.title, short: s.short, focus: s.focus || [], downIds: s.down || [],"
            " downLabels: (s.down || []).map((id) => { const n = l.diagram.nodes.find((node) => node.id === id); return n ? n.label : id; })"
            " })) })); })()"
        )
        self.check_equal(len(self.lessons or []), 8, "lesson data exposes eight lessons to the player")

    # ── Test: every lesson and step via Next clicks ─────────────────────────
    async def test_all_lessons(self):
        self.section("All 8 lessons, every step (clicking Next)")
        if not self.lessons:
            return
        for li, lesson in enumerate(self.lessons):
            ok = await self.wait_js(f"document.querySelector('#lessonView h1') && document.querySelector('#lessonView h1').textContent === {json.dumps(lesson['title'])}", timeout=5)
            if not self.check(ok, f"{lesson['id']}: lesson view opens (h1 = {lesson['title']})", await self.text("#lessonView h1")):
                break
            steps = lesson["steps"]
            step_ok = True
            for si, step in enumerate(steps):
                n = len(steps)
                title_ok = await self.wait_js(f"document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === {json.dumps(step['title'])}", timeout=4)
                if not title_ok:
                    self.check(False, f"{lesson['id']} step {si + 1}: title is {step['title']}", await self.text("#stepTitle"))
                    step_ok = False
                    break
                eyebrow = await self.text("#stepEyebrow")
                svg_label = await self.attr("#stageFrame svg", "aria-label") or ""
                strip_current = await self.attr("#stepStrip .strip-step.is-current", "data-step")
                nodes = await self.count("#stageFrame svg .diagram-node")
                down_suffix = ("Down: " + ", ".join(step["downLabels"])) if step["downLabels"] else ""
                label_ok = f"Step {si + 1} of {n}: {step['title']}" in svg_label and ((down_suffix in svg_label) if down_suffix else ("Down:" not in svg_label))
                self.check(eyebrow == f"Step {si + 1} of {n}" and label_ok and strip_current == str(si) and nodes == lesson["nodes"],
                           f"{lesson['id']} step {si + 1}/{n}: {step['title']}",
                           f"eyebrow={eyebrow!r} strip={strip_current!r} nodes={nodes} label={svg_label!r}")
                classes_bad = await self.js(
                    "(function () {"
                    " const focus = new Set(" + json.dumps(step["focus"]) + ");"
                    " const down = new Set(" + json.dumps(step["downIds"]) + ");"
                    " const bad = [];"
                    " document.querySelectorAll('#stageFrame svg .diagram-node').forEach((node) => {"
                    "  const id = node.getAttribute('data-node');"
                    "  const wantFocus = focus.has(id) && !down.has(id);"
                    "  const wantDown = down.has(id);"
                    "  const wantDim = !focus.has(id) && !wantDown;"
                    "  if (node.classList.contains('is-focus') !== wantFocus || node.classList.contains('is-down') !== wantDown || node.classList.contains('is-dim') !== wantDim) bad.push(id);"
                    " });"
                    " return bad;"
                    "})()"
                )
                self.check(not classes_bad, f"{lesson['id']} step {si + 1}: node focus/down/dim classes match the data", f"mismatched nodes: {classes_bad}")
                if si < n - 1:
                    await self.click("#nextBtn")
                    nxt = steps[si + 1]
                    arrived = await self.wait_js(f"document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === {json.dumps(nxt['title'])}", timeout=4)
                    if not self.check(arrived, f"{lesson['id']} step {si + 1}: Next advances to step {si + 2}"):
                        step_ok = False
                        break
                    self.check_equal(await self.js("location.hash"), f"#/course/{lesson['id']}/{si + 2}", f"{lesson['id']} step {si + 2}: URL updated with replaceState")
                else:
                    await self.click("#nextBtn")
                    focused = await self.wait_js("document.activeElement && document.activeElement.id === 'takeawaysTitle'", timeout=3)
                    self.check(focused, f"{lesson['id']}: Finish lesson focuses Key takeaways")
                    self.check_equal(await self.js("location.hash"), f"#/course/{lesson['id']}/{n}", f"{lesson['id']}: Finish keeps the last-step URL")
                    self.check_equal(await self.text("#stepTitle"), step["title"], f"{lesson['id']}: Finish keeps the last step visible")
            if not step_ok:
                break
            self.clean_errors(f"{lesson['id']} all steps")
            if li < len(self.lessons) - 1:
                self.check(await self.count("#nextLessonLink, .next-lesson") > 0, f"{lesson['id']}: next-lesson link exists")
                await self.click(".next-lesson")
                next_title = self.lessons[li + 1]["title"]
                opened = await self.wait_js(f"document.querySelector('#lessonView h1') && document.querySelector('#lessonView h1').textContent === {json.dumps(next_title)}", timeout=5)
                self.check(opened, f"{lesson['id']}: next lesson opens ({next_title})")
                self.check((await self.js("window.scrollY")) <= 2, f"{lesson['id']}: changing lesson scrolls to top")

    # ── Test: deep links, invalid routes, step clamping ─────────────────────
    async def test_routes(self):
        self.section("Deep links, invalid routes and step clamping")
        await self.load("#/course/caching/3")
        opened = await self.wait_js("document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === 'A miss pays full price'", timeout=5)
        self.check(opened, "deep link #/course/caching/3 opens step 3")
        self.check_equal(await self.text("#stepEyebrow"), "Step 3 of 6", "deep link shows STEP 3 OF 6")
        self.check_equal(await self.js("location.hash"), "#/course/caching/3", "deep link keeps canonical URL")
        self.check_equal(await self.count("#stepStrip .strip-step.is-done"), 2, "steps before the current step render as done")
        self.check(await self.js("document.getElementById('prevBtn').disabled === false"), "Back is enabled on step 3")
        self.check_equal(await self.text("#calloutLabel"), "Trade-off", "default callout label is Trade-off")
        self.check(await self.count("#stepCallout [id='calloutText']") == 1 and "The first read after invalidation" in (await self.text("#calloutText")),
                   "callout shows the step takeaway")
        self.clean_errors("deep link")

        await self.load("#/course/caching/999")
        self.check_equal(await self.js("location.hash"), "#/course/caching/6", "bad high step (999) clamps to the last step and rewrites the URL")
        self.check_equal(await self.text("#stepEyebrow"), "Step 6 of 6", "clamped high step renders the last step")
        self.check_equal(await self.text("#nextLabel"), "Finish lesson", "last step's primary button says Finish lesson")

        await self.load("#/course/caching/0")
        self.check_equal(await self.js("location.hash"), "#/course/caching/1", "bad low step (0) clamps to step 1")
        self.check_equal(await self.text("#stepEyebrow"), "Step 1 of 6", "clamped low step renders step 1")
        self.check(await self.js("document.getElementById('prevBtn').disabled === true"), "Back is disabled on step 1")

        await self.load("#/course/caching/not-a-number")
        self.check_equal(await self.js("location.hash"), "#/course/caching/1", "non-numeric step falls back to step 1")

        await self.load("#/course/does-not-exist/2")
        self.check_equal(await self.text(".notfound-card h1"), "Page not found", "unknown lesson id shows the friendly not-found view")
        self.check(await self.js("Boolean(document.querySelector('header.topbar')) && Boolean(document.querySelector('footer.site-footer')) && !document.querySelector('.course-layout')"),
                   "not-found view stays inside the app shell")
        self.check(await self.js("Boolean(document.querySelector('.notfound-card a[href=\"#/\"]'))"), "not-found view links back to the course")

        await self.load("#/definitely/unknown")
        self.check_equal(await self.text(".notfound-card h1"), "Page not found", "unknown route shows the not-found view")
        self.check(await self.js("document.getElementById('menuBtn').hidden === true"), "course menu button is hidden outside course routes")
        self.clean_errors("not-found views")

        # Root resumes the last visited lesson and step.
        await self.load("#/course/replication/4")
        self.check_equal(await self.text("#stepTitle"), "Failover is a promotion with a gap", "replication step 4 deep link renders")
        await self.load("", fresh=True)
        self.check_equal(await self.js("location.hash"), "#/course/replication/4", "root route resumes the last visited lesson and step")
        self.check_equal(await self.text("#stepTitle"), "Failover is a promotion with a gap", "resumed step renders after root redirect")
        self.clean_errors("root resume")

    # ── Test: prev/next, strip, keyboard and search focus guard ─────────────
    async def test_step_controls(self):
        self.section("Prev/Next, step strip, arrow keys and typing guard")
        await self.load("#/course/caching/3")
        await self.wait_for("document.getElementById('stepTitle').textContent === 'A miss pays full price'", "deep link ready for controls")
        self.check_equal(await self.count("#stepStrip .strip-step"), 6, "strip renders one button per step")

        await self.click("#prevBtn")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'A cache hit is a short circuit'", timeout=3), "Back moves to step 2")
        self.check_equal(await self.js("location.hash"), "#/course/caching/2", "Back updates the URL")
        await self.wait_for(
            "document.getElementById('liveRegion').textContent.indexOf('Step 2 of 6: A cache hit is a short circuit. Trade-off: A hit saves a database round trip') === 0",
            "live region announces the step title and takeaway", timeout=2,
        )

        await self.press("ArrowLeft", "ArrowLeft", 37)
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'Every layer can cache'", timeout=3), "ArrowLeft moves to step 1")
        self.check_equal(await self.js("location.hash"), "#/course/caching/1", "ArrowLeft updates the URL")
        self.check(await self.js("document.getElementById('prevBtn').disabled === true"), "Back disables at step 1")

        await self.press("ArrowLeft", "ArrowLeft", 37)
        await asyncio.sleep(0.15)
        self.check_equal(await self.text("#stepTitle"), "Every layer can cache", "ArrowLeft at step 1 does nothing")
        self.check_equal(await self.js("location.hash"), "#/course/caching/1", "ArrowLeft at step 1 keeps the URL")

        await self.press("ArrowRight", "ArrowRight", 39)
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'A cache hit is a short circuit'", timeout=3), "ArrowRight moves to step 2")
        self.check_equal(await self.js("location.hash"), "#/course/caching/2", "ArrowRight updates the URL")

        await self.click("#stepStrip .strip-step[data-step='4']")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'Invalidation can cause a stampede'", timeout=3), "step strip jumps to step 5")
        self.check_equal(await self.js("location.hash"), "#/course/caching/5", "step strip updates the URL")
        self.check_equal(await self.attr("#stepStrip .strip-step.is-current", "data-step"), "4", "strip marks the clicked step current")
        self.check_equal(await self.count("#stepStrip .strip-step.is-done"), 4, "strip marks previous steps done")
        self.check_equal(await self.text("#stepCallout .callout-label"), "Trade-off", "callout label stays consistent across steps")

        await self.click("#stepStrip .strip-step[data-step='0']")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'Every layer can cache'", timeout=3), "step strip jumps back to step 1")
        self.check(await self.js("document.getElementById('prevBtn').disabled === true"), "Back disables again at step 1")

        # Step changes must not jump page scroll.
        await self.click("#stepStrip .strip-step[data-step='3']")
        await self.wait_js("document.getElementById('stepTitle').textContent === 'Fill the cache with a TTL'", timeout=3)
        await self.js("window.scrollTo(0, 240)")
        await asyncio.sleep(0.12)
        y_before = await self.js("window.scrollY")
        await self.press("ArrowRight", "ArrowRight", 39)
        await self.wait_js("document.getElementById('stepTitle').textContent === 'Invalidation can cause a stampede'", timeout=3)
        y_after = await self.js("window.scrollY")
        self.check(y_before > 50 and abs(y_after - y_before) <= 2, "arrow-key step change does not jump page scroll", f"scrollY {y_before} -> {y_after}")
        await self.js("window.scrollTo(0, 0)")

        # Typing in search must not trigger step shortcuts.
        await self.js("document.activeElement && document.activeElement.blur && document.activeElement.blur()")
        await self.press("k", "KeyK", 75, modifiers=2)
        self.check(await self.wait_js("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", timeout=3), "Ctrl+K opens search and focuses its input")
        step_before = await self.text("#stepTitle")
        hash_before = await self.js("location.hash")
        await self.press("ArrowRight", "ArrowRight", 39)
        await self.press("ArrowLeft", "ArrowLeft", 37)
        await asyncio.sleep(0.15)
        self.check_equal(await self.text("#stepTitle"), step_before, "arrow keys in the search input do not change the step")
        self.check_equal(await self.js("location.hash"), hash_before, "arrow keys in the search input do not change the URL")
        await self.press("Escape", "Escape", 27)
        self.check(await self.wait_js("document.getElementById('searchOverlay').hidden", timeout=3), "Escape closes the search overlay")
        self.clean_errors("step controls")

    # ── Test: progress, theme and reset ─────────────────────────────────────
    async def test_progress_theme_reset(self):
        self.section("Completion, persistence, theme and reset")
        await self.load("#/course/load-balancing/1")
        await self.wait_for("document.getElementById('stepTitle').textContent === 'The front door: L4 or L7'", "load-balancing step 1 ready")
        self.check_equal(await self.text("#progressText"), "0 of 8 complete", "progress starts at 0 of 8")
        self.check_equal(await self.attr("#completeBtn", "aria-pressed"), "false", "complete button starts unpressed")
        self.check_equal(await self.text("#completeLabel"), "Mark lesson complete", "complete button starts with Mark lesson complete")
        self.check_equal(await self.js("document.querySelector('[data-module-count=\"01\"]').textContent"), "0/2", "module 01 count starts at 0/2")

        await self.click("#completeBtn")
        self.check(await self.wait_js("document.getElementById('progressText').textContent === '1 of 8 complete'", timeout=3), "marking complete updates sidebar progress text")
        self.check_equal(await self.attr("#completeBtn", "aria-pressed"), "true", "complete button becomes pressed")
        self.check_equal(await self.text("#completeLabel"), "Lesson complete", "complete button label becomes Lesson complete")
        self.check_equal(await self.js("document.querySelector('[data-module-count=\"01\"]').textContent"), "1/2", "module 01 count becomes 1/2")
        self.check(await self.js("document.querySelector('.side-lesson[data-lesson-link=\"load-balancing\"]').classList.contains('is-done')"), "sidebar lesson row shows completed state")
        self.check_contains(await self.text(".side-lesson[data-lesson-link='load-balancing']"), "(completed)", "sidebar completed state is available to screen readers")
        self.check_equal(await self.attr("#progressBar", "aria-valuenow"), "1", "progressbar aria-valuenow updates")
        self.check(await self.js("document.querySelector('.side-lesson[data-lesson-link=\"load-balancing\"] .side-check svg') !== null"), "sidebar completed row shows a check icon")
        stored = await self.js("JSON.parse(localStorage.getItem('scale:progress:v1'))")
        self.check(isinstance(stored, dict) and stored.get("completed") == ["load-balancing"], "completion is written to scale:progress:v1", str(stored))

        reloaded = await self.reload()
        self.check(reloaded, "page reload completes")
        self.check(await self.wait_js("document.getElementById('progressText') && document.getElementById('progressText').textContent === '1 of 8 complete'", timeout=4), "completion survives a reload")
        self.check_equal(await self.attr("#completeBtn", "aria-pressed"), "true", "complete state survives a reload")
        self.check(await self.js("document.querySelector('.side-lesson[data-lesson-link=\"load-balancing\"]').classList.contains('is-done')"), "sidebar check survives a reload")

        # Theme toggle + persistence.
        self.check_equal(await self.js("document.documentElement.getAttribute('data-theme')"), "light", "theme starts light")
        await self.click("#themeBtn")
        self.check(await self.wait_js("document.documentElement.getAttribute('data-theme') === 'dark'", timeout=2), "theme toggle switches to dark")
        self.check_equal(await self.attr("#themeBtn", "aria-label"), "Switch to light theme", "theme button aria-label updates for dark mode")
        self.check_equal(await self.js("localStorage.getItem('scale:theme')"), "dark", "theme choice is persisted")
        self.check(await self.wait_js("getComputedStyle(document.body).backgroundColor === 'rgb(14, 16, 19)'", timeout=2), "dark theme tokens are applied to the page")
        reloaded = await self.reload()
        self.check(reloaded, "reload after theme switch completes")
        self.check(await self.wait_js("document.documentElement.getAttribute('data-theme') === 'dark' && document.getElementById('themeBtn').getAttribute('aria-label') === 'Switch to light theme'", timeout=4),
                   "dark theme persists after reload")

        # Mark complete off and on again (toggle).
        await self.click("#completeBtn")
        self.check(await self.wait_js("document.getElementById('completeBtn').getAttribute('aria-pressed') === 'false'", timeout=3), "complete button toggles off")
        self.check_equal(await self.text("#progressText"), "0 of 8 complete", "progress text returns to 0 of 8")
        await self.click("#completeBtn")
        self.check(await self.wait_js("document.getElementById('completeBtn').getAttribute('aria-pressed') === 'true'", timeout=3), "complete button toggles on again")
        self.check_equal(await self.text("#progressText"), "1 of 8 complete", "progress text returns to 1 of 8")

        # Reset progress (confirm accepted) keeps the theme.
        await self.js("window.confirm = () => true")
        await self.click("#resetProgressBtn")
        self.check(await self.wait_js("document.getElementById('progressText').textContent === '0 of 8 complete'", timeout=3), "Reset progress clears the count")
        self.check_equal(await self.attr("#progressBar", "aria-valuenow"), "0", "Reset progress resets the progressbar")
        self.check_equal(await self.attr("#completeBtn", "aria-pressed"), "false", "Reset progress unmarks the current lesson")
        self.check_equal(await self.text("#completeLabel"), "Mark lesson complete", "Reset progress restores the complete button label")
        self.check_equal(await self.js("document.querySelector('[data-module-count=\"01\"]').textContent"), "0/2", "Reset progress restores module counts")
        self.check(await self.js("document.querySelector('.side-lesson[data-lesson-link=\"load-balancing\"]').classList.contains('is-done') === false"), "Reset progress removes sidebar check marks")
        self.check_equal(await self.js("localStorage.getItem('scale:progress:v1')"), None, "Reset progress removes the stored progress key")
        self.check_equal(await self.js("document.documentElement.getAttribute('data-theme')"), "dark", "Reset progress keeps the dark theme")
        self.check_equal(await self.js("localStorage.getItem('scale:theme')"), "dark", "Reset progress keeps the stored theme")
        self.check_equal(await self.js("location.hash"), "#/course/load-balancing/1", "Reset progress keeps the user on the current step")

        # Confirming cancel leaves progress alone.
        await self.js("window.confirm = () => false")
        await self.click("#completeBtn")
        await self.wait_js("document.getElementById('progressText').textContent === '1 of 8 complete'", timeout=3)
        await self.click("#resetProgressBtn")
        await asyncio.sleep(0.15)
        self.check_equal(await self.text("#progressText"), "1 of 8 complete", "cancelling the reset confirm leaves progress intact")
        await self.js("window.confirm = () => true")
        await self.click("#resetProgressBtn")
        await self.wait_js("document.getElementById('progressText').textContent === '0 of 8 complete'", timeout=3)
        self.clean_errors("progress, theme and reset")

    # ── Test: search overlay ────────────────────────────────────────────────
    async def test_search(self):
        self.section("Search overlay")
        await self.load("#/course/one-server-to-many/1")
        await self.wait_for("Boolean(document.getElementById('stepTitle'))", "course ready for search tests")
        self.check(await self.js("document.getElementById('searchOverlay').hidden === true"), "search overlay starts hidden")

        # Ctrl+K opens; empty query suggests lessons.
        await self.press("k", "KeyK", 75, modifiers=2)
        self.check(await self.wait_js("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", timeout=3), "Ctrl+K opens search and moves focus to the input")
        self.check(await self.js("document.querySelector('.search-dialog').getAttribute('role') === 'dialog' && document.querySelector('.search-dialog').getAttribute('aria-modal') === 'true'"), "search overlay is a labelled modal dialog")
        self.check_equal(await self.attr("#searchInput", "aria-expanded"), "true", "combobox aria-expanded is true while open")
        self.check_equal(await self.count("#searchResults .search-result"), 8, "empty query shows 8 suggested lessons")
        self.check_equal(await self.text("#searchResults .search-group-label"), "Suggested lessons", "empty query is grouped as Suggested lessons")
        self.check(await self.js("[...document.querySelectorAll('#searchResults .search-badge')].every((b) => b.textContent === 'Lesson')"), "suggestions carry Lesson badges")

        await self.insert_text("outbox")
        self.check(await self.wait_js("(document.querySelector('#searchResults .search-result .search-result-title') || {}).textContent === 'Fix it with a transactional outbox'", timeout=3), "typing outbox surfaces the transactional outbox step first")
        self.check_equal(await self.text("#searchResults .search-result.is-active .search-badge"), "Step", "top match is badged Step")
        self.check_contains(await self.text("#searchResults .search-result.is-active .search-result-context"), "Queues & Async", "top match is from the Queues & Async lesson")
        self.check(await self.js("document.getElementById('searchInput').getAttribute('aria-activedescendant') === document.querySelector('#searchResults .search-result.is-active').id"), "aria-activedescendant tracks the active result")
        await self.press("Enter", "Enter", 13)
        self.check(await self.wait_js("document.getElementById('searchOverlay').hidden && location.hash === '#/course/queues/3'", timeout=4), "Enter on a result navigates to the step")
        self.check(await self.wait_js("document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === 'Fix it with a transactional outbox'", timeout=4), "navigated search result renders the expected step")
        self.check_equal(await self.text("#lessonView h1"), "Queues & Async", "navigated search result renders the expected lesson")

        # "/" opens search; arrow navigation across results; Esc restores focus.
        await self.press("/", "Slash", 191)
        self.check(await self.wait_js("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", timeout=3), "slash opens search")
        await self.insert_text("stampede")
        self.check(await self.wait_js("(document.querySelector('#searchResults .search-result .search-result-title') || {}).textContent === 'Invalidation can cause a stampede'", timeout=3), "typing stampede surfaces the caching step first")
        total = await self.count("#searchResults .search-result")
        self.check(total >= 2, "stampede returns at least a step and a lesson", f"found {total}")
        id0 = await self.attr("#searchResults .search-result.is-active", "id")
        await self.press("ArrowDown", "ArrowDown", 40)
        active_after_down = await self.attr("#searchResults .search-result.is-active", "id")
        self.check(id0 == "search-option-0" and active_after_down == "search-option-1", "ArrowDown moves the active result", f"{id0} -> {active_after_down}")
        self.check_equal(await self.attr("#searchResults .search-result[aria-selected='true']", "aria-selected"), "true", "arrow-selected option exposes aria-selected=true")
        await self.press("ArrowUp", "ArrowUp", 38)
        self.check_equal(await self.attr("#searchResults .search-result.is-active", "id"), "search-option-0", "ArrowUp moves the active result back")
        await self.press("Escape", "Escape", 27)
        self.check(await self.wait_js("document.getElementById('searchOverlay').hidden", timeout=3), "Esc closes the search overlay")
        self.check_equal(await self.active_id(), "searchBtn", "closing search returns focus to the trigger")

        # Click opens; backdrop click closes with focus return.
        await self.click("#searchBtn")
        self.check(await self.wait_js("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", timeout=3), "clicking the search button opens search")
        self.check_equal(await self.attr("#searchBtn", "aria-expanded"), "true", "search trigger reports aria-expanded=true")
        await self.click_at(1380, 860)
        self.check(await self.wait_js("document.getElementById('searchOverlay').hidden", timeout=3), "clicking the backdrop closes search")
        self.check_equal(await self.active_id(), "searchBtn", "backdrop close returns focus to the search button")
        self.check_equal(await self.attr("#searchBtn", "aria-expanded"), "false", "search trigger reports aria-expanded=false after close")
        self.check_equal(await self.js("location.hash"), "#/course/queues/3", "closing search does not navigate")

        # Focus trap: Tab cycles inside the dialog; result options are not tab stops.
        await self.click("#searchBtn")
        await self.wait_for("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", "search opens for the focus-trap check")
        tab_trail = []
        for _ in range(6):
            await self.press_tab()
            tab_trail.append(await self.js(
                "(() => { const a = document.activeElement; return { id: a ? a.id : null,"
                " inside: Boolean(a && a.closest('.search-dialog')), inResults: Boolean(a && a.closest('#searchResults')) }; })()"
            ))
        self.check(all(item["inside"] for item in tab_trail), "Tab cycles inside the open search dialog without leaking focus", str(tab_trail))
        self.check(
            all(not item["inResults"] for item in tab_trail) and {item["id"] for item in tab_trail} == {"searchInput", "searchClose"},
            "Tab visits only the search input and close button (result options stay non-tabbable)",
            str(tab_trail),
        )
        await self.press_tab(shift=True)
        shift_state = await self.js(
            "(() => { const a = document.activeElement; return { id: a ? a.id : null, inside: Boolean(a && a.closest('.search-dialog')) }; })()"
        )
        self.check(shift_state["inside"] and shift_state["id"] in ("searchInput", "searchClose"), "Shift+Tab also stays inside the search dialog", str(shift_state))
        self.check(await self.js("!document.getElementById('searchOverlay').hidden"), "search remains open throughout Tab cycling")
        await self.press("Escape", "Escape", 27)
        self.check(await self.wait_js("document.getElementById('searchOverlay').hidden", timeout=3), "Escape closes search after Tab cycling")
        self.check_equal(await self.active_id(), "searchBtn", "focus returns to the search trigger after the focus-trap check")

        # User input must be rendered as text, never as markup.
        await self.click("#searchBtn")
        await self.wait_js("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", timeout=3)
        payload = '<img src=x onerror="window.__xss=1">'
        await self.insert_text(payload)
        self.check(await self.wait_js("Boolean(document.querySelector('#searchResults .search-empty'))", timeout=3), "a query with no matches shows the empty state")
        self.check_equal(await self.count("#searchResults img"), 0, "query text is never injected as markup")
        self.check_equal(await self.js("typeof window.__xss"), "undefined", "query script payload does not execute")
        self.check_contains(await self.text("#searchResults .search-empty"), payload, "empty state echoes the literal query as text")
        await self.press("Escape", "Escape", 27)
        self.check(await self.wait_js("document.getElementById('searchOverlay').hidden", timeout=3), "Escape closes the empty-state search")
        self.clean_errors("search")

    # ── Test: autoplay ──────────────────────────────────────────────────────
    async def test_autoplay(self):
        self.section("Autoplay control")
        await self.load("#/course/load-balancing/2")
        await self.wait_for("document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === 'Round robin is pleasantly dumb'", "autoplay test starts on step 2")
        self.check(await self.js("document.getElementById('autoplayBtn').getBoundingClientRect().width > 0 && document.getElementById('autoplayBtn').getAttribute('aria-pressed') === 'false'"), "Play button is visible with aria-pressed=false")
        self.check_equal(await self.text("#autoplayLabel"), "Play", "autoplay starts labelled Play")
        await self.click("#autoplayBtn")
        self.check(await self.wait_js("document.getElementById('autoplayBtn').getAttribute('aria-pressed') === 'true' && document.getElementById('autoplayLabel').textContent === 'Pause'", timeout=2), "clicking Play toggles autoplay on")
        self.check_equal(await self.attr("#autoplayBtn", "aria-label"), "Pause autoplay", "autoplay button label switches to Pause autoplay")
        await self.wait_for("document.getElementById('stepEyebrow').textContent === 'Step 3 of 6'", "autoplay advances one step after 5 seconds", timeout=7.5)
        self.check_equal(await self.js("location.hash"), "#/course/load-balancing/3", "autoplay keeps the URL in sync")
        self.check_equal(await self.text("#stepTitle"), "Least connections follows load", "autoplay landed on the next step title")
        self.check_equal(await self.attr("#autoplayBtn", "aria-pressed"), "true", "autoplay remains on while advancing")
        await self.click("#autoplayBtn")
        self.check(await self.wait_js("document.getElementById('autoplayBtn').getAttribute('aria-pressed') === 'false' && document.getElementById('autoplayLabel').textContent === 'Play'", timeout=2), "clicking Pause toggles autoplay off")
        self.check_equal(await self.js("location.hash"), "#/course/load-balancing/3", "pausing autoplay does not navigate")

        # Manual navigation must always win over autoplay.
        await self.load("#/course/load-balancing/3")
        await self.wait_for("document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === 'Least connections follows load'", "manual-stop test starts on step 3")
        await self.click("#autoplayBtn")
        await self.wait_for("document.getElementById('autoplayBtn').getAttribute('aria-pressed') === 'true'", "autoplay is running before manual Next")
        await self.click("#nextBtn")
        await self.wait_for("document.getElementById('stepEyebrow').textContent === 'Step 4 of 6'", "manual Next advances while autoplay is running", timeout=3)
        self.check(await self.wait_js(
            "document.getElementById('autoplayBtn').getAttribute('aria-pressed') === 'false'"
            " && document.getElementById('autoplayLabel').textContent === 'Play'"
            " && document.getElementById('autoplayBtn').getAttribute('aria-label') === 'Autoplay steps'", timeout=2
        ), "manual Next stops autoplay and resets its control")
        self.check_equal(await self.js("location.hash"), "#/course/load-balancing/4", "manual Next keeps the URL on the chosen step")
        self.check_equal(await self.text("#stepTitle"), "Health checks remove dead servers", "manual Next lands on step 4")
        await asyncio.sleep(5.4)
        self.check_equal(await self.text("#stepEyebrow"), "Step 4 of 6", "no auto-advance occurs after manual Next stopped autoplay")
        self.check_equal(await self.js("location.hash"), "#/course/load-balancing/4", "URL stays on the manually chosen step after the old timer window")
        self.check_equal(await self.attr("#autoplayBtn", "aria-pressed"), "false", "autoplay stays off after the old timer window")
        self.clean_errors("autoplay")

    # ── Test: fullscreen stage ──────────────────────────────────────────────
    async def test_fullscreen(self):
        self.section("Fullscreen stage")
        await self.load("#/course/caching/1")
        await self.wait_for("document.getElementById('stageCard') && document.getElementById('fullscreenBtn').getAttribute('aria-label') === 'Enter fullscreen diagram'", "fullscreen test ready")
        await self.click("#fullscreenBtn")
        active = await self.wait_js(
            "Boolean(document.fullscreenElement) || document.getElementById('stageCard').classList.contains('is-pseudo-fullscreen')", timeout=4
        )
        self.check(active, "fullscreen button puts the stage into fullscreen or the CSS fallback")
        if active:
            self.check(await self.wait_js("document.getElementById('fullscreenBtn').getAttribute('aria-label') === 'Exit fullscreen'", timeout=2), "fullscreen button becomes an Exit fullscreen control")
            self.check(await self.js(
                "(() => { const ids = ['stageFrame', 'autoplayBtn', 'fullscreenBtn']; return ids.every((id) => {"
                " const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }); })()"
            ), "toolbar and stage stay visible inside the fullscreen viewport")
            self.check(await self.js("document.fullscreenElement === document.getElementById('stageCard') || (document.getElementById('stageCard').classList.contains('is-pseudo-fullscreen') && getComputedStyle(document.getElementById('stageCard')).position === 'fixed')"),
                       "fullscreen stage is either the native fullscreen element or fixed fallback")
            # Exit through the control when possible, otherwise through the browser API / Escape.
            await self.click("#fullscreenBtn")
            exited = await self.wait_js("!document.fullscreenElement && !document.getElementById('stageCard').classList.contains('is-pseudo-fullscreen')", timeout=3)
            if not exited:
                if await self.js("Boolean(document.fullscreenElement)"):
                    await self.js("document.exitFullscreen()")
                else:
                    await self.press("Escape", "Escape", 27)
                exited = await self.wait_js("!document.fullscreenElement && !document.getElementById('stageCard').classList.contains('is-pseudo-fullscreen')", timeout=3)
            self.check(exited, "fullscreen exits cleanly")
            self.check(await self.wait_js("document.getElementById('fullscreenBtn').getAttribute('aria-label') === 'Enter fullscreen diagram'", timeout=2), "fullscreen control resets after exit")
            self.check(await self.js("!document.body.classList.contains('no-scroll') && getComputedStyle(document.body).overflowY !== 'hidden'"), "exiting fullscreen restores page scrolling")
        self.clean_errors("fullscreen")

    # ── Test: responsive widths and mobile drawer ───────────────────────────
    async def test_viewports(self):
        self.section("Responsive layout at 1440 / 1024 / 768 / 390")
        for width, height, label in ((1440, 900, "1440x900"), (1024, 900, "1024x900"), (768, 900, "768x900"), (390, 844, "390x844")):
            await self.set_viewport(width, height, mobile=(width <= 480))
            await self.load("#/course/queues/6")
            await self.wait_for("document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === 'Backpressure, priorities and queue age'", f"{label}: lesson renders")
            await self.no_horizontal_overflow(label, width)
            stage = await self.js(
                "(() => { const vp = document.getElementById('stageViewport'); const svg = document.querySelector('#stageFrame svg');"
                " const hint = document.getElementById('stageSwipeHint'); const sr = svg.getBoundingClientRect();"
                " return { sw: vp.scrollWidth, cw: vp.clientWidth, svgW: sr.width, svgH: sr.height, hintVisible: !hint.hidden && hint.getBoundingClientRect().width > 0 }; })()"
            )
            if width < 768:
                self.check(stage["sw"] > stage["cw"] + 200, f"{label}: stage scrolls horizontally instead of shrinking", str(stage))
                self.check(stage["svgW"] >= 700 and stage["svgH"] >= 400, f"{label}: diagram renders at readable size", str(stage))
                self.check(stage["hintVisible"], f"{label}: swipe affordance is visible inside the stage header")
            else:
                self.check(stage["sw"] <= stage["cw"] + 4, f"{label}: stage fits its column without internal scrolling", str(stage))
                self.check(not stage["hintVisible"], f"{label}: swipe affordance is hidden on wide layouts")
            if width < 1024:
                self.check(await self.js("document.getElementById('menuBtn').getClientRects().length > 0"), f"{label}: course menu button is shown below 1024px")
                self.check(await self.js("getComputedStyle(document.getElementById('courseSidebar')).visibility === 'hidden'"), f"{label}: off-canvas sidebar starts hidden")
            else:
                self.check(await self.js("getComputedStyle(document.getElementById('menuBtn')).display === 'none'"), f"{label}: course menu button is hidden at 1024px and above")
                self.check(await self.js("getComputedStyle(document.getElementById('courseSidebar')).visibility === 'visible'"), f"{label}: sidebar is visible on desktop")
        await self.set_viewport(390, 844, mobile=True)
        await self.load("#/course/queues/6")
        await self.wait_for("document.getElementById('nextBtn') && document.getElementById('nextBtn').getBoundingClientRect().width > 0", "mobile: step panel controls exist")
        controls_ok = await self.js(
            "(() => { const a = document.getElementById('prevBtn').getBoundingClientRect(); const b = document.getElementById('nextBtn').getBoundingClientRect();"
            " return a.left >= 0 && b.right <= innerWidth + 1; })()"
        )
        self.check(controls_ok, "390x844: Back and Next fit inside the mobile viewport without horizontal overflow")
        await self.set_viewport(1440, 900)
        self.clean_errors("responsive widths")

    async def test_mobile(self):
        self.section("Mobile drawer, lesson selection and controls (390x844)")
        await self.set_viewport(390, 844, mobile=True)
        # Deterministic light theme and empty progress before the mobile run.
        await self.js("localStorage.setItem('scale:theme', 'light'); localStorage.removeItem('scale:progress:v1');")
        await self.load("#/course/one-server-to-many/1")
        await self.wait_for("document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === 'One box is a fine start'", "mobile: lesson 1 opens")
        await self.no_horizontal_overflow("390x844 course", 390)
        stage = await self.js(
            "(() => { const vp = document.getElementById('stageViewport'); const svg = document.querySelector('#stageFrame svg');"
            " const hint = document.getElementById('stageSwipeHint'); const sr = svg.getBoundingClientRect(); const vr = vp.getBoundingClientRect();"
            " const top = document.elementFromPoint(vr.left + vr.width / 2, vr.top + vr.height / 2);"
            " return { sw: vp.scrollWidth, cw: vp.clientWidth, svgW: sr.width, svgH: sr.height, frameLeft: sr.left, viewportLeft: vr.left,"
            "   hintVisible: !hint.hidden && hint.getBoundingClientRect().width > 0, hintText: hint.textContent.trim(), overflowX: getComputedStyle(vp).overflowX }; })()"
        )
        self.check(stage["sw"] > stage["cw"] + 200 and stage["overflowX"] in ("auto", "scroll"), "mobile: stage is an internal horizontal scroller", str(stage))
        self.check(stage["svgW"] >= 700 and stage["svgH"] >= 400, "mobile: diagram keeps readable dimensions (~720px wide)", str(stage))
        self.check(stage["frameLeft"] < stage["viewportLeft"], "mobile: stage starts panned toward the focused nodes (or clamps at the edge)", str(stage))
        self.check(stage["hintVisible"] and "Swipe diagram" in stage["hintText"], "mobile: swipe hint is visible before any manual pan")
        await asyncio.sleep(0.12)
        await self.js("(() => { const vp = document.getElementById('stageViewport'); vp.scrollLeft = Math.min(vp.scrollWidth - vp.clientWidth, vp.scrollLeft + 70); return true; })()")
        self.check(await self.wait_js("document.getElementById('stageSwipeHint').hidden === true && document.getElementById('stageShell').classList.contains('is-hint-dismissed')", timeout=2), "mobile: the swipe hint disappears after a manual pan")
        await self.no_horizontal_overflow("390x844 after panning the stage", 390)
        # Mobile URL bars fire height-only resizes; they must not reset the hint or pan.
        await self.set_viewport(390, 760, mobile=True)
        await asyncio.sleep(0.22)
        self.check(await self.js("document.getElementById('stageSwipeHint').hidden === true && document.getElementById('stageShell').classList.contains('is-hint-dismissed')"),
                   "mobile: a height-only resize (URL bar) does not resurrect the dismissed hint")
        await self.set_viewport(390, 844, mobile=True)
        await asyncio.sleep(0.22)
        self.check(await self.js("document.getElementById('stageSwipeHint').hidden === true"), "mobile: restoring the viewport height keeps the hint dismissed")
        self.check(await self.js("document.getElementById('menuBtn').getClientRects().length > 0 && document.getElementById('menuBtn').getAttribute('aria-expanded') === 'false'"), "mobile: menu button is visible and collapsed")
        self.check(await self.js("getComputedStyle(document.getElementById('courseSidebar')).visibility === 'hidden' && document.getElementById('sidebarBackdrop').hidden === true"), "mobile: sidebar and backdrop start hidden")

        await self.click("#menuBtn")
        self.check(await self.wait_js("document.getElementById('courseLayout').classList.contains('drawer-open') && document.getElementById('menuBtn').getAttribute('aria-expanded') === 'true'", timeout=3), "mobile: menu button opens the sidebar drawer")
        self.check(await self.wait_js("document.getElementById('sidebarBackdrop').hidden === false && document.activeElement.id === 'sidebarClose'", timeout=2), "mobile: drawer shows a backdrop and moves focus to its close button")
        self.check(await self.wait_js("document.getElementById('courseSidebar').getBoundingClientRect().left >= -1", timeout=2), "mobile: drawer slides fully on-screen")
        sidebar_rect = await self.js("(() => { const r = document.getElementById('courseSidebar').getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, vw: innerWidth }; })()")
        self.check(sidebar_rect["left"] >= -1 and sidebar_rect["right"] > 100 and sidebar_rect["right"] <= sidebar_rect["vw"] + 1, "mobile: drawer is on-screen", str(sidebar_rect))
        await self.no_horizontal_overflow("390x844 with drawer open", 390)

        await self.press("Escape", "Escape", 27)
        self.check(await self.wait_js("!document.getElementById('courseLayout').classList.contains('drawer-open') && document.getElementById('menuBtn').getAttribute('aria-expanded') === 'false'", timeout=3), "mobile: Escape closes the drawer")
        self.check(await self.wait_js("document.getElementById('sidebarBackdrop').hidden === true && document.activeElement.id === 'menuBtn'", timeout=2), "mobile: closing the drawer returns focus to the menu button")

        await self.click("#menuBtn")
        await self.wait_js("document.getElementById('courseLayout').classList.contains('drawer-open')", timeout=3)
        await self.wait_js("document.getElementById('courseSidebar').getBoundingClientRect().left >= -1", timeout=2)
        await self.click("#courseSidebar .side-lesson[data-lesson-link='queues']")
        self.check(await self.wait_js("location.hash.startsWith('#/course/queues/') && document.querySelector('#lessonView h1') && document.querySelector('#lessonView h1').textContent === 'Queues & Async'", timeout=5), "mobile: choosing a lesson in the drawer navigates to it")
        self.check(await self.wait_js("!document.getElementById('courseLayout').classList.contains('drawer-open') && document.getElementById('sidebarBackdrop').hidden === true && !document.body.classList.contains('no-scroll')", timeout=3), "mobile: choosing a lesson closes the drawer and unlocks scrolling")
        await self.no_horizontal_overflow("390x844 queues lesson", 390)
        self.check(await self.js("document.getElementById('menuBtn').getClientRects().length > 0"), "mobile: menu button remains available after navigation")
        self.check_equal(await self.js("window.scrollY <= 2"), True, "mobile: lesson change scrolls back to the top")

        await self.click("#nextBtn")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'The dual-write bug loses reminders'", timeout=3), "mobile: Next button advances the step")
        self.check_equal(await self.js("location.hash"), "#/course/queues/2", "mobile: Next updates the URL")
        self.check(await self.wait_js("!document.getElementById('stageSwipeHint').hidden", timeout=2), "mobile: the swipe hint returns for the new step's pan position")
        self.check(await self.js("document.getElementById('stageViewport').scrollWidth > document.getElementById('stageViewport').clientWidth + 200"), "mobile: the new step is still pannable")
        await self.click("#prevBtn")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'Move slow work off the request'", timeout=3), "mobile: Back button returns to step 1")
        await self.js("window.scrollTo(0, 0)")
        await self.press("ArrowRight", "ArrowRight", 39)
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'The dual-write bug loses reminders'", timeout=3), "mobile: ArrowRight still advances steps")
        await self.no_horizontal_overflow("390x844 after step changes", 390)
        await self.js("window.scrollTo(0, 0)")
        self.clean_errors("mobile")

    # ── Screenshots ─────────────────────────────────────────────────────────
    async def take_screenshots(self):
        self.section("Screenshots → .qa/shots")
        SHOTS_DIR.mkdir(parents=True, exist_ok=True)
        for old in SHOTS_DIR.glob("*.png"):
            old.unlink()
        await self.set_viewport(1440, 900)

        async def prepare(theme: str, hash_fragment: str, fresh: bool = True):
            await self.js(
                "(() => { localStorage.setItem('scale:theme', " + json.dumps(theme) + "); localStorage.removeItem('scale:progress:v1'); return true; })()"
            )
            await self.load(hash_fragment, fresh=fresh)
            await asyncio.sleep(0.35)

        async def capture(name: str, expected: tuple[int, int] | None = None):
            result = await self.cdp.call("Page.captureScreenshot", {"format": "png", "fromSurface": True, "captureBeyondViewport": False})
            data = base64.b64decode(result["data"])
            path = SHOTS_DIR / name
            path.write_bytes(data)
            width, height = struct.unpack(">II", data[16:24])
            self.shot_files.append((name, width, height, len(data)))
            dims_ok = True if expected is None else (width, height) == expected
            self.check(dims_ok, f"screenshot {name}: {width}x{height}, {len(data) // 1024} KB", f"expected {expected}")

        # 01 desktop light: first lesson, first step.
        await prepare("light", "")
        self.check(await self.wait_js("location.hash === '#/course/one-server-to-many/1' && document.getElementById('stepTitle').textContent === 'One box is a fine start'", timeout=5), "screenshot 01 state: lesson 1 step 1")
        await capture("01-desktop-light.png", (1440, 900))

        # 02 desktop step: caching step 3.
        await prepare("light", "#/course/caching/3")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'A miss pays full price'", timeout=5), "screenshot 02 state: caching step 3")
        await capture("02-desktop-step.png", (1440, 900))

        # 03 desktop dark.
        await prepare("dark", "#/course/sharding/3")
        self.check(await self.wait_js("document.documentElement.getAttribute('data-theme') === 'dark' && document.getElementById('stepTitle').textContent === 'Shard by tenant to keep queries local'", timeout=5), "screenshot 03 state: dark sharding step 3")
        await capture("03-desktop-dark.png", (1440, 900))

        # 04 mobile (the stage pans at 720px; focused ladder nodes are centred).
        await self.set_viewport(390, 844, mobile=True)
        await prepare("light", "#/course/optimization-ladder/2")
        self.check(await self.wait_js("document.getElementById('stepTitle').textContent === 'Fix the query shape first'", timeout=5), "screenshot 04 state: mobile optimization ladder step 2")
        self.check(await self.js("document.getElementById('stageViewport').scrollWidth > document.getElementById('stageViewport').clientWidth + 200 && !document.getElementById('stageSwipeHint').hidden"), "screenshot 04 state: pannable stage and swipe hint are visible")
        await capture("04-mobile.png", (390, 844))

        # 05 search overlay (desktop).
        await self.set_viewport(1440, 900)
        await prepare("light", "#/course/caching/5")
        await self.press("k", "KeyK", 75, modifiers=2)
        ok = await self.wait_js("!document.getElementById('searchOverlay').hidden && document.activeElement.id === 'searchInput'", timeout=3)
        if ok:
            await self.insert_text("stampede")
            await self.wait_js("Boolean(document.querySelector('#searchResults .search-result.is-active'))", timeout=3)
            await asyncio.sleep(0.25)
            await capture("05-search.png", (1440, 900))
        else:
            self.check(False, "screenshot 05 state: search overlay opens")
        if await self.js("!document.getElementById('searchOverlay').hidden"):
            await self.press("Escape", "Escape", 27)
            await self.wait_js("document.getElementById('searchOverlay').hidden", timeout=2)

        # 06 footer takeaways + quiz (answer opened).
        await prepare("light", "#/course/caching/3")
        await self.click(".quiz-details summary")
        self.check(await self.js("document.querySelector('.quiz-details').open === true"), "screenshot 06 state: quiz answer is open")
        await self.js("document.getElementById('takeaways').scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy(0, -6); true")
        await asyncio.sleep(0.3)
        await capture("06-footer-quiz.png", (1440, 900))

        # 07 case placeholder.
        await prepare("light", "#/case/hospital-booking")
        self.check(await self.wait_js("Boolean(document.querySelector('.case-card'))", timeout=5), "screenshot 07 state: case placeholder renders")
        await capture("07-case-placeholder.png", (1440, 900))

        # One representative screenshot per lesson.
        extra = {
            "one-server-to-many": ("One box", 4),
            "load-balancing": ("Redundant LB", 6),
            "caching": ("Every layer", 1),
            "replication": ("Reads dominate", 1),
            "sharding": ("Tenant key", 3),
            "queues": ("Outbox", 3),
            "consistency": ("Quorums", 3),
            "optimization-ladder": ("Scale out", 6),
        }
        for lesson in self.lessons or []:
            lesson_id = lesson["id"]
            _, step_no = extra[lesson_id]
            await prepare("light", f"#/course/{lesson_id}/{step_no}")
            expected_title = lesson["steps"][step_no - 1]["title"]
            ok = await self.wait_js(
                "document.getElementById('stepTitle') && document.getElementById('stepTitle').textContent === " + json.dumps(expected_title), timeout=5
            )
            self.check(ok, f"screenshot lesson-{lesson_id} state: step {step_no}")
            await capture(f"lesson-{lesson_id}.png", (1440, 900))

        self.section("Saved screenshots")
        for name, width, height, size in self.shot_files:
            print(f"  {name}: {width}x{height}, {size // 1024} KB")
        self.check(len(self.shot_files) >= 15, "all required screenshots were written")

    # ── Runner ──────────────────────────────────────────────────────────────
    async def run(self):
        await self.cdp.call("Page.enable")
        await self.cdp.call("Runtime.enable")
        await self.cdp.call("Log.enable")
        await self.cdp.call("Network.enable")
        await self.cdp.call("Network.setCacheDisabled", {"cacheDisabled": True})

        groups = [
            ("initial load", self.test_initial),
            ("all lessons", self.test_all_lessons),
            ("routes", self.test_routes),
            ("step controls", self.test_step_controls),
            ("progress/theme/reset", self.test_progress_theme_reset),
            ("search", self.test_search),
            ("autoplay", self.test_autoplay),
            ("fullscreen", self.test_fullscreen),
            ("viewports", self.test_viewports),
            ("mobile", self.test_mobile),
        ]
        for label, func in groups:
            try:
                await func()
            except Exception as exc:
                self.check(False, f"{label}: test group completed without an unexpected error", f"{type(exc).__name__}: {exc}")
                # Try to recover to a known desktop page for later groups.
                with contextlib.suppress(Exception):
                    await self.set_viewport(1440, 900)
                    await self.load("", fresh=True)

        if self.with_shots:
            try:
                await self.take_screenshots()
            except Exception as exc:
                self.check(False, "screenshots: completed without an unexpected error", f"{type(exc).__name__}: {exc}")

        # Final global checks.
        self.section("Console + network hygiene")
        self.check(not self.console_errors, "no console errors or exceptions across the whole session", "; ".join(self.console_errors[:5]))
        self.check(not self.external_requests, "no external network requests were made", "; ".join(self.external_requests[:5]))
        self._error_mark = len(self.console_errors)
        self._external_mark = len(self.external_requests)

        total = self.passed + self.failed
        print(f"\nSummary: {self.passed}/{total} checks passed, {self.failed} failed, {len(self.shot_files)} screenshots")
        if self.failed:
            print("Failed checks:")
            for name in self.failures:
                print(f"  - {name}")
            return 1
        print("PASS — Scale Studio smoke tests passed.")
        return 0


async def main_async(args) -> int:
    try:
        chrome_bin = find_chrome()
    except FileNotFoundError as exc:
        print(f"FAIL  smoke: {exc}")
        return 2

    http_port = free_port()
    debug_port = free_port()
    base_url = f"http://127.0.0.1:{http_port}"
    temp_dir = tempfile.mkdtemp(prefix="scale-studio-chrome-")
    chrome_log = Path(temp_dir) / "chrome.log"
    server = None
    chrome = None
    cdp = None
    try:
        # 1. Static server
        server = subprocess.Popen(
            [sys.executable, "-m", "http.server", str(http_port), "--bind", "127.0.0.1"],
            cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
        )
        opener = local_opener()
        up = False
        for _ in range(80):
            try:
                with opener.open(f"{base_url}/index.html", timeout=0.5) as response:
                    if response.status == 200:
                        up = True
                        break
            except Exception:
                await asyncio.sleep(0.08)
        if not up:
            print("FAIL  smoke: static HTTP server did not start")
            return 2

        # 2. Headless Chromium
        cmd = [
            chrome_bin,
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-color-profile=srgb",
            "--force-device-scale-factor=1",
            "--window-size=1440,900",
            "--remote-debugging-port=" + str(debug_port),
            "--user-data-dir=" + temp_dir,
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--disable-component-update",
            "--disable-sync",
            "--disable-extensions",
            "--disable-default-apps",
            "--metric-recording-only",
            "--mute-audio",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
            "about:blank",
        ]
        log_handle = open(chrome_log, "wb")
        chrome = subprocess.Popen(cmd, stdout=log_handle, stderr=subprocess.STDOUT, start_new_session=True)
        ws_url = None
        for _ in range(120):
            if chrome.poll() is not None:
                break
            try:
                targets = http_json(f"http://127.0.0.1:{debug_port}/json/list")
                pages = [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]
                if pages:
                    ws_url = pages[0]["webSocketDebuggerUrl"]
                    break
            except Exception:
                pass
            await asyncio.sleep(0.1)
        if not ws_url:
            log_handle.flush()
            tail = chrome_log.read_text(errors="replace")[-2000:] if chrome_log.exists() else ""
            print(f"FAIL  smoke: Chromium did not expose a debugging target (exit={chrome.poll()})")
            print(tail)
            return 2

        async with websockets.connect(ws_url, max_size=None) as ws:
            smoke = Smoke(Cdp(ws, None), base_url, shots=args.shots)
            cdp = smoke.cdp
            cdp.on_event = smoke.on_event
            cdp.start()
            try:
                return await smoke.run()
            finally:
                await cdp.close()
    finally:
        if chrome is not None:
            with contextlib.suppress(Exception):
                os.killpg(chrome.pid, signal.SIGTERM)
            try:
                chrome.wait(timeout=4)
            except Exception:
                with contextlib.suppress(Exception):
                    os.killpg(chrome.pid, signal.SIGKILL)
        if server is not None:
            with contextlib.suppress(Exception):
                os.killpg(server.pid, signal.SIGTERM)
            with contextlib.suppress(Exception):
                server.wait(timeout=3)
        with contextlib.suppress(Exception):
            log_handle.close()
        shutil.rmtree(temp_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Scale Studio headless smoke tests")
    parser.add_argument("--shots", action="store_true", help="also write screenshots to .qa/shots/")
    args = parser.parse_args()
    try:
        return asyncio.run(main_async(args))
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
