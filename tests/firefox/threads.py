import os
import subprocess
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory

from selenium import webdriver
from selenium.common.exceptions import StaleElementReferenceException
from selenium.webdriver.common.keys import Keys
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


def dismiss_prompt(w):
    if w.execute_script(
        """return [...document.querySelectorAll('[role=dialog]')].some(e=>e.innerText.includes('Say more with Threads'))"""
    ):
        w.switch_to.active_element.send_keys(Keys.ESCAPE)
        return True
    return False


def visible(w):
    return w.execute_script("""return [...document.querySelectorAll('button.zen-save')].filter(b=>{
      const r=b.getBoundingClientRect()
      return r.width===44 && r.height===44 && r.top>0 && r.bottom<innerHeight && b.parentElement.contains(document.elementFromPoint(r.left+22,r.top+22))
    })""")


def check(path, number, name, dimensions, reply=False):
    d.get("https://www.threads.com/" + path)

    def choose(w):
        if dismiss_prompt(w):
            return False
        buttons = visible(w)
        if dimensions == "720,1280":
            buttons = [
                b
                for b in buttons
                if w.execute_script(
                    'return arguments[0].parentElement.querySelector("video")?.readyState >= 1', b
                )
            ]
        return len(buttons) > number and buttons[number]

    if reply:
        wait.until(choose)

        def reply_link(w):
            if dismiss_prompt(w):
                return False
            return w.execute_script(
                """const found=[...document.querySelectorAll('a[href*="/post/"]')].find(a=>a.pathname.endsWith('/media')&&!a.pathname.startsWith(location.pathname+'/')&&a.querySelector('img')?.width>100);if(!found)window.scrollBy(0,400);return found"""
            )

        link = wait.until(reply_link)
        name = link.get_attribute("pathname").split("/")[-2]
        d.execute_script('arguments[0].scrollIntoView({block:"center",behavior:"instant"})', link)

        def choose(w):
            if dismiss_prompt(w):
                return False
            buttons = w.find_elements(
                "css selector", f'a[href*="/post/{name}/media"] button.zen-save'
            )
            return buttons and buttons[0] in visible(w) and buttons[0]

    first = wait.until(choose)

    def stable(w):
        nonlocal first
        current = choose(w)
        if current and current == first:
            return current
        first = current
        return False

    def hover(w):
        b = stable(w)
        if not b:
            return False
        frame = b.find_element("xpath", "..")
        webdriver.ActionChains(w, duration=80).move_to_element_with_offset(
            frame, 10, 0
        ).move_to_element(frame).perform()
        return b if b.is_displayed() else False

    b = wait.until(hover)
    assert [item for item in visible(d) if item.is_displayed()] == [b]
    d.save_screenshot(str(build / ("threads-" + name + ".png")))
    b = wait.until(choose)
    assert d.execute_script(
        """const b=arguments[0],r=b.getBoundingClientRect(),s=b.querySelector('svg').getBoundingClientRect();return Math.abs(r.x+22-s.x-10)<0.1&&Math.abs(r.y+22-s.y-10)<0.1&&[1,22,43].every(x=>[1,22,43].every(y=>b.contains(document.elementFromPoint(r.x+x,r.y+y))))""",
        b,
    )
    margins = d.execute_script(
        """const b=arguments[0], r=b.getBoundingClientRect(), f=b.parentElement.querySelector('video,img').getBoundingClientRect();return [r.left-f.left+5,f.bottom-r.bottom+5]""",
        b,
    )
    print("Visible insets:", margins, flush=True)
    assert all(abs(n - 11) < 1 for n in margins), margins
    if dimensions == "720,1280":
        b.find_element("xpath", "..").screenshot(str(build / "threads-offset-after.png"))
    before = set(folder.iterdir())
    b.click()

    def complete(w):
        if w.find_elements("css selector", "button.zen-save[data-state=error]"):
            raise AssertionError("Lookup failed")
        files = set(folder.iterdir()) - before
        if len(files) == 1:
            f = files.pop()
            if f.suffix in [".jpg", ".webp", ".png", ".avif", ".mp4"] and f.stat().st_size > 1024:
                return f
        return None

    f = WebDriverWait(d, 90, poll_frequency=0.15).until(complete)
    tracks = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "stream=codec_name,width,height",
            "-of",
            "csv=p=0",
            f,
        ],
        text=True,
    )
    print(path, f.name, f.stat().st_size, tracks.strip(), flush=True)
    assert f.stem.removesuffix("(1)") == "Threads-" + name
    if reply:
        assert tracks.split(",")[0] in {"mjpeg", "webp", "png", "av1"}
    else:
        assert dimensions in tracks
    if path.endswith("/media"):
        assert f.read_bytes() == (folder / ("Threads-" + name + ".jpg")).read_bytes()
    if f.suffix == ".mp4":
        assert "aac" in tracks
    assert d.current_url.rstrip("/").endswith(path)


with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    options.set_preference("browser.download.dir", tmp)
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        d.install_web_extension(str(build / "anysave.xpi"), permanent=False)
        d.set_window_size(1440, 1000)
        wait = WebDriverWait(
            d, 12, poll_frequency=0.3, ignored_exceptions=(StaleElementReferenceException,)
        )
        try:
            check("@nasa/post/Dg6dD0wkdD8", 0, "Dg6dD0wkdD8", "2048,1628")
            check("@nasa/post/DgqUeutEh_9", 1, "DgqUeutEh_9-2", "1080,1350")
            check("@instagram/post/DhBHzkbkqWW", 0, "DhBHzkbkqWW", "720,1280")
            check("@nasa/post/Dg6dD0wkdD8/media", 0, "Dg6dD0wkdD8", "2048,1628")
            check("@jmfschulpzand/post/Dg4nZfriPAG", 0, None, "mjpeg", reply=True)
        except Exception:
            d.save_screenshot(str(build / "threads-failure.png"))
            print(
                d.current_url,
                [
                    (b.rect, b.get_attribute("data-state"))
                    for b in d.find_elements("css selector", "button.zen-save")
                ],
                list(folder.iterdir()),
            )
            raise
