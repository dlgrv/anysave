import json
import os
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
paths = {
    "instagram": "/p/album/",
    "threads": "/@user/post/album",
    "tiktok": "/@user/photo/1234567890123",
}


def fixture(target, origin):
    with ZipFile(build / "anysave.xpi") as package, ZipFile(target, "w") as out:
        manifest = json.loads(package.read("manifest.json"))
        for entry in manifest["content_scripts"]:
            site = next(key for key in paths if f"sites/{key}/{key}.js" in entry["js"])
            entry["matches"] = ["http://127.0.0.1" + paths[site]]
            if site == "tiktok":
                entry["js"].insert(0, "local.js")
        out.writestr("manifest.json", json.dumps(manifest))
        out.writestr("local.js", "const fetch = url => window.fetch(new URL(url).pathname)")
        for name in package.namelist():
            if name == "manifest.json":
                continue
            if name != "background/background.js":
                out.writestr(name, package.read(name))
                continue
            source = package.read(name).decode()
            start = "async (message, sender) => {"
            assert source.count(start) == 1
            routes = {path: f"https://www.{key}.com{path}" for key, path in paths.items()}
            source = source.replace(
                start,
                start
                + f"""
              const local = new URL(sender.url)
              if (local.origin !== '{origin}') throw new Error('Not a fixture')
              sender = {{...sender, url: {json.dumps(routes)}[local.pathname]}}
            """,
            )
            hook = "browser.downloads.download({"
            assert source.count(hook) == 1
            source = source.replace(
                hook,
                f"""((options) => {{
                const resource = new URL(options.url)
                if (resource.protocol === 'https:') options.url = '{origin}' + resource.pathname
                return browser.downloads.download(options)
              }})({{""",
            )
            out.writestr(name, source)


def page(site):
    files = ["https://s.cdninstagram.com/" + name + ".mp4" for name in ["first", "second"]]
    record = {
        "code": "album",
        "media_type": 8,
        "carousel_media": [
            {"media_type": 2, "video_versions": [{"url": url, "width": 320, "height": 320}]}
            for url in files
        ],
    }
    media = f'<video preload="none" src="{files[1]}"></video>'
    script_id = ""
    if site == "tiktok":
        script_id = "SIGI_STATE"
        code = paths[site].split("/")[-1]
        photos = [
            {"imageURL": {"urlList": [f"https://p16.tiktokcdn.com/{name}.jpg"]}}
            for name in ["first", "second"]
        ]
        record = {"ItemModule": {code: {"id": code, "imagePost": {"images": photos}}}}
        media = '<img data-swiper-slide-index="1">'
    return f'''<style>article,img,video{{display:block;width:320px;height:320px;position:relative}}</style>
        <script type="application/json" id="{script_id}">{json.dumps(record)}</script>
        <article role="dialog" data-e2e="browse-video">{media}</article>
'''.encode()


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        site = next((key for key, path in paths.items() if self.path == path), None)
        if site:
            body = page(site)
            mime = "text/html"
        elif self.path in ["/second.mp4", "/second.jpg"]:
            body = b"\xff\xd8\xff" + self.headers.get("Cookie", "").encode()
            mime = "application/octet-stream"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'",
        )
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Page) as server:
    origin = f"http://127.0.0.1:{server.server_port}"
    folder = Path(tmp)
    addon = folder / "fixture.xpi"
    fixture(addon, origin)
    options = webdriver.FirefoxOptions()
    options.binary_location = os.getenv("ZEN_BIN", "/Applications/Zen.app/Contents/MacOS/zen")
    options.add_argument("-headless")
    options.enable_bidi = True
    options.set_preference("privacy.userContext.enabled", True)
    options.set_preference("browser.download.folderList", 2)
    options.set_preference("browser.download.dir", tmp)
    options.set_preference("browser.download.alwaysOpenPanel", False)
    Thread(target=server.serve_forever, daemon=True).start()
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        d.install_web_extension(str(addon), permanent=False)
        wait = WebDriverWait(d, 8, poll_frequency=0.1)
        d.get(origin + paths["instagram"])
        d.add_cookie({"name": "session", "value": "default", "path": "/"})
        for site, filename in [
            ("instagram", "Instagram-album-2.mp4"),
            ("threads", "Threads-album-2.mp4"),
            ("tiktok", "TikTok-1234567890123-2.jpg"),
        ]:
            tab = d.browsing_context.create(
                type="tab", user_context=d.browser.create_user_context()
            )
            d.switch_to.window(tab)
            d.get(origin + paths[site])
            assert d.execute_script("return document.cookie") == ""
            d.execute_script("document.cookie = 'session=' + arguments[0] + '; path=/'", site)
            assert d.execute_script("return document.cookie") == "session=" + site
            media = d.find_element("css selector", "img,video")
            webdriver.ActionChains(d).move_to_element(media).perform()
            button = wait.until(lambda w: w.find_element("css selector", "button.zen-save"))
            button.click()
            wait.until(lambda _, b=button: b.get_attribute("data-state") in ["started", "error"])
            assert button.get_attribute("data-state") == "started", site
            output = folder / filename
            wait.until(lambda _, file=output: file.exists() and file.stat().st_size > 0)
            assert output.read_bytes() == b"\xff\xd8\xffsession=" + site.encode(), (
                output.read_bytes()
            )
            print("PASS: click, message, container and file:", filename)
    server.shutdown()
