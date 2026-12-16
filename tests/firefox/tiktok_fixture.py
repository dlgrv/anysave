import base64
import json
import os
import re
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile

from selenium import webdriver
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

if not __debug__:
    raise SystemExit("Run browser checks without Python optimization")

build = Path(__file__).resolve().parents[2] / "build"
build.mkdir(exist_ok=True)
options = webdriver.FirefoxOptions()
options.binary_location = os.getenv("ZEN_BIN", "/Applications/Zen.app/Contents/MacOS/zen")
options.add_argument("-headless")
options.set_preference("browser.download.folderList", 2)
options.set_preference("browser.download.useDownloadDir", True)
options.set_preference("browser.download.alwaysOpenPanel", False)
code = "6718335390845095173"
path = "/@scout2015/video/" + code


def fixture_background(source):
    pattern = (
        r"browser\.runtime\.onMessage\.addListener\(\s*async\s*\(message,\s*sender\)\s*=>\s*\{"
    )
    patched, count = re.subn(
        pattern, r'\g<0>\n  sender = {...sender, url: "https://www.tiktok.com/"};\n', source
    )
    assert count == 1, "Expected one background message listener"
    return patched


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(html.encode())


with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Page) as server:
    folder = Path(tmp)
    options.set_preference("browser.download.dir", tmp)
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        d.set_window_size(1440, 980)
        d.set_script_timeout(120)
        d.get("https://www.tiktok.com" + path)
        with ZipFile(build / "anysave.xpi") as pkg:
            js = "\n".join(
                pkg.read(f"sites/tiktok/{s}").decode() for s in ["tiktok-media.js", "tiktok.js"]
            )
            data = d.execute_async_script(
                js
                + """
              const done = arguments[1],item=tikMetadata(document,arguments[0])
              if (!item) return done(null)
              const urls=tikOptions(item,0)
              tikFile(urls,'video').then(({blob,url})=>{
                const reader=new FileReader()
                reader.onload=()=>done([urls.indexOf(url),reader.result.split(',')[1]])
                reader.readAsDataURL(blob)
              },()=>done(null))
            """,
                code,
            )
            assert data and data[0] == 0, "Highest quality guest source unavailable"
            clip = base64.b64decode(data[1])
            print("Public source:", len(clip), flush=True)
            image = subprocess.check_output(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-i",
                    "pipe:0",
                    "-frames:v",
                    "1",
                    "-f",
                    "image2pipe",
                    "-vcodec",
                    "mjpeg",
                    "pipe:1",
                ],
                input=clip,
            )
            local = folder / "fixture.xpi"
            with ZipFile(local, "w") as out:
                for name in pkg.namelist():
                    source = pkg.read(name)
                    if name == "manifest.json":
                        manifest = json.loads(source)
                        (script,) = (
                            entry
                            for entry in manifest["content_scripts"]
                            if "sites/tiktok/tiktok.js" in entry["js"]
                        )
                        script["matches"] = ["http://127.0.0.1/*"]
                        script["js"].insert(0, "fixture.js")
                        source = json.dumps(manifest)
                    if name == "background/background.js":
                        source = fixture_background(source.decode())
                    out.writestr(name, source)
                out.writestr(
                    "fixture.js",
                    f"""const fetch = async url => {{
                  const key = new URL(url).pathname
                  if (key.endsWith('video')) return new Response(Uint8Array.from(atob('{data[1]}'),c=>c.charCodeAt(0)))
                  if (key.endsWith('photo2')) return new Response(Uint8Array.from(atob('{base64.b64encode(image).decode()}'),c=>c.charCodeAt(0)))
                  return new Response('<html>not media</html>')
                }}""",
                )
        d.install_web_extension(str(local), permanent=False)
        Thread(target=server.serve_forever, daemon=True).start()
        wait = WebDriverWait(d, 12, poll_frequency=0.1)
        for kind in ["video", "photo"]:
            cdn = "https://p16.tiktokcdn.com/"
            item = {"id": code, "video": {"playAddr": cdn + "video"}}
            media = f'<div id="xgwrapper-0-{code}"><video width="360" height="640"></video></div>'
            if kind == "photo":
                item = {
                    "id": code,
                    "imagePost": {
                        "images": [
                            {"imageURL": {"urlList": [cdn + "photo" + str(i)]}} for i in [1, 2]
                        ]
                    },
                }
                media = '<div data-swiper-slide-index="1"><img width="360" height="640"></div>'
            state = json.dumps(
                {"__DEFAULT_SCOPE__": {"webapp.video-detail": {"itemInfo": {"itemStruct": item}}}}
            )
            html = f'<script type="application/json" id="__UNIVERSAL_DATA_FOR_REHYDRATION__">{state}</script><article><section data-e2e="feed-video" style="position:relative;width:360px;height:640px">{media}</section></article>'
            d.get("http://127.0.0.1:" + str(server.server_port) + path.replace("video", kind))
            b = wait.until(lambda w: w.find_elements("css selector", "button.zen-save"))[0]
            webdriver.ActionChains(d).move_to_element(
                d.find_element("css selector", "video,img")
            ).perform()
            assert b.is_displayed()
            b.click()
            wait.until(lambda _, b=b: b.get_attribute("data-state") in ["started", "error"])
            assert b.get_attribute("data-state") == "started", b.accessible_name
            out = folder / ("TikTok-" + code + (".mp4" if kind == "video" else "-2.jpg"))
            expected = clip if kind == "video" else image
            wait.until(
                lambda _, out=out, expected=expected: (
                    out.exists() and out.stat().st_size == len(expected)
                )
            )
            assert out.read_bytes() == expected
            tracks = subprocess.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-show_entries",
                    "stream=codec_name,width,height",
                    "-of",
                    "csv=p=0",
                    out,
                ],
                text=True,
            )
            print(out.name, out.stat().st_size, tracks.strip(), flush=True)
            assert "720,1280" in tracks and (
                "aac" in tracks if kind == "video" else "mjpeg" in tracks
            )
        server.shutdown()
