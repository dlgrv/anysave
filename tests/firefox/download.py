import json
import os
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile

from selenium import webdriver
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loopback import (
    Page,
    check_downloads,
    click,
    document,
    downloads,
    paths,
    patterns,
    setup,
    video,
)

if not __debug__:
    raise SystemExit("Run browser checks without Python optimization")

build = Path(__file__).resolve().parents[2] / "build"


def fixture(target, origin, version=None):
    with ZipFile(build / "anysave.xpi") as package, ZipFile(target, "w") as out:
        manifest = json.loads(package.read("manifest.json"))
        if version:
            manifest["version"] = version
        for entry in manifest["content_scripts"]:
            site = next(
                key for key in patterns if any(f.startswith(f"sites/{key}/") for f in entry["js"])
            )
            entry["matches"] = ["http://127.0.0.1" + rule for rule in patterns[site]]
            if site == "tiktok":
                entry["js"].insert(0, "local.js")
        manifest["host_permissions"] = ["http://127.0.0.1/*"]
        out.writestr("manifest.json", json.dumps(manifest))
        out.writestr("local.js", "const fetch = url => window.fetch(new URL(url).pathname)")
        for name in package.namelist():
            if name == "manifest.json":
                continue
            if name not in {"background/background.js", "background/firefox.js"}:
                out.writestr(name, package.read(name))
                continue
            source = package.read(name).decode()
            if name == "background/background.js":
                start = "async function download(message, sender) {"
                assert source.count(start) == 1
                routes = {
                    rule[:-1]: f"https://www.{site}.com"
                    for site, rules in patterns.items()
                    for rule in rules
                }
                source = source.replace(
                    start,
                    start
                    + f"""
                  {{
                    const local = new URL(sender.url)
                    if (local.origin !== '{origin}') throw new Error('Not a fixture')
                    const routes = {json.dumps(routes)}
                    const prefix = Object.keys(routes).find(key => local.pathname.startsWith(key))
                    sender = {{...sender, url: routes[prefix] + local.pathname}}
                  }}
                """,
                )
                out.writestr(name, source)
                continue
            assert source.count("const fetchTrack = fetch") == 1
            source = source.replace(
                "const fetchTrack = fetch",
                f"const fetchTrack = (url, options) => fetch('{origin}' + new URL(url).pathname, options)",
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


def check_upgrade_download(driver, folder, server, stage):
    wait = WebDriverWait(driver, 8, poll_frequency=0.1)
    wait.until(lambda w: w.find_element("css selector", "button.zen-save"))
    assert len(driver.find_elements("css selector", "button.zen-save")) == 1, stage
    before = set(folder.glob("Instagram-upgrade*.mp4"))
    click(driver, wait)
    expected = server.files["/full.mp4"]
    wait.until(
        lambda _: any(
            file.read_bytes() == expected
            for file in set(folder.glob("Instagram-upgrade*.mp4")) - before
        ),
        stage,
    )
    assert len(set(folder.glob("Instagram-upgrade*.mp4")) - before) == 1, stage
    print("PASS: download", stage)


with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Page) as server:
    origin = f"http://127.0.0.1:{server.server_port}"
    folder = Path(tmp)
    addon = folder / "fixture.xpi"
    previous = folder / "previous.xpi"
    setup(server, folder, firefox=True)
    route = "/reel/upgrade/"
    server.pages.add(route)
    server.files[route] = document('<video preload="none"></video>', {"code": "upgrade", **video()})
    fixture(previous, origin, version="0.5.9")
    fixture(addon, origin)
    options = webdriver.FirefoxOptions()
    options.binary_location = os.getenv("ZEN_BIN", "/Applications/Zen.app/Contents/MacOS/zen")
    profile = folder / "profile"
    profile.mkdir()
    options.add_argument("-headless")
    options.add_argument("-profile")
    options.add_argument(str(profile))
    options.enable_bidi = True
    options.set_preference("privacy.userContext.enabled", True)
    options.set_preference("browser.download.folderList", 2)
    options.set_preference("browser.download.dir", tmp)
    options.set_preference("browser.download.alwaysOpenPanel", False)
    Thread(target=server.serve_forever, daemon=True).start()
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        wait = WebDriverWait(d, 8, poll_frequency=0.1)
        old = d.install_web_extension(str(previous), permanent=False)
        d.get(origin + route)
        button = wait.until(lambda w: w.find_element("css selector", "button.zen-save"))
        d.execute_script("window.beforeUpgrade = true")
        current = d.install_web_extension(str(addon), permanent=False)
        assert current.id == old.id
        wait.until(
            lambda w: any(b != button for b in w.find_elements("css selector", "button.zen-save")),
            "The upgraded extension did not replace the old button",
        )
        assert d.execute_script("return window.beforeUpgrade"), "Upgrade reloaded the page"
        check_upgrade_download(d, folder, server, "after upgrade without reload")
        d.refresh()
        check_upgrade_download(d, folder, server, "after reload")
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        d.install_web_extension(str(addon), permanent=False)
        d.get(origin + route)
        check_upgrade_download(d, folder, server, "after restart and temporary reinstall")
        wait = WebDriverWait(d, 8, poll_frequency=0.1)
        d.get(origin + paths["instagram"])
        d.add_cookie({"name": "session", "value": "default", "path": "/"})
        for site, filename in downloads:
            tab = d.browsing_context.create(
                type="tab", user_context=d.browser.create_user_context()
            )
            d.switch_to.window(tab)
            d.get(origin + paths[site])
            assert d.execute_script("return document.cookie") == ""
            d.execute_script("document.cookie = 'session=' + arguments[0] + '; path=/'", site)
            assert d.execute_script("return document.cookie") == "session=" + site
            click(d, wait)
            output = folder / filename
            wait.until(lambda _, file=output: file.exists() and file.stat().st_size > 0)
            assert output.read_bytes() == b"\xff\xd8\xffsession=" + site.encode(), (
                output.read_bytes()
            )
            print("PASS: click, message, container and file:", filename)
        check_downloads(d, server, folder, origin)
    server.shutdown()
