import os
import subprocess
import sys
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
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


def showcase(d):
    d.get('data:text/html,<body style="display:flex;margin:0">')
    with ZipFile(build / "anysave.xpi") as pkg:
        d.execute_script(
            'document.head.appendChild(document.createElement("style")).textContent=arguments[0]',
            pkg.read("ui/button.css").decode(),
        )
        d.execute_script(
            pkg.read("ui/button.js").decode()
            + """
              for (const state of ['idle','busy','started','error']) {
                const box = document.createElement('div')
                box.style.cssText = `position:relative;width:25%;height:92px;background:${['busy','error'].includes(state)?'#151515':'#fff'}`
                document.body.append(box)
                const b = saveButton(async () => {})
                box.append(b)
                setButtonState(b,state)
              }
            """
        )
    buttons = d.find_elements("css selector", "button")
    assert len(buttons) == 4, "Missing download states"
    assert buttons[1].get_attribute("aria-busy") == "true"
    assert len({b.accessible_name for b in buttons}) == 4
    for width in [375, 768, 1280]:
        d.set_window_size(width, 720)
        for button in buttons:
            assert button.size == {"width": 44, "height": 44}
            offsets = d.execute_script(
                """const b=arguments[0],r=b.getBoundingClientRect(),f=b.parentElement.getBoundingClientRect();return [r.left-f.left,f.bottom-r.bottom]""",
                button,
            )
            assert offsets == [6, 6], offsets
        d.find_element("tag name", "body").screenshot(str(build / f"states-{width}.png"))

    def expect_active(*indices):
        states = d.execute_script("""return [...document.querySelectorAll('button')].map(b=>{
          const r=b.getBoundingClientRect()
          return [Number(getComputedStyle(b).opacity), b.contains(document.elementFromPoint(r.x+22,r.y+22))]
        })""")
        assert states == [[int(i in indices), i in indices] for i in range(4)], (indices, states)

    def leave():
        ActionChains(d).move_to_element(d.find_element("tag name", "body")).move_by_offset(
            0, 120
        ).perform()

    leave()
    expect_active()
    for i, b in enumerate(buttons):
        ActionChains(d).move_to_element(b.find_element("xpath", "..")).perform()
        expect_active(i)
        ActionChains(d).move_to_element(b).perform()
        expect_active(i)
    leave()
    expect_active()
    ActionChains(d).send_keys(Keys.TAB).perform()
    assert d.switch_to.active_element == buttons[0]
    expect_active(0)
    ActionChains(d).move_to_element(buttons[0]).click_and_hold().perform()
    d.find_element("tag name", "body").screenshot(str(build / "press.png"))
    ActionChains(d).release().perform()
    assert buttons[0].accessible_name == "Download started"
    print("PASS: button states and pointer activation")


def visit(d, path):
    d.get("https://www.instagram.com/" + path)
    wait.until(lambda w: w.find_elements("css selector", "main img,main video"))

    def ready(w):
        assert not w.find_elements("css selector", "[role=dialog] button.zen-save"), (
            "Avatar has download button"
        )
        for close in w.find_elements("css selector", '[role=dialog] svg[aria-label="Close"]'):
            close.click()
            return False
        return w.find_elements("css selector", "main button.zen-save")

    wait.until(ready)
    if path == "instagram/":
        d.execute_script(
            'document.querySelector("main a[href*=\\"/reel/\\"] button.zen-save").scrollIntoView({block:"center"})'
        )
    return wait.until(
        lambda w: (
            w.execute_script("""return [...document.querySelectorAll('button.zen-save')].find(b=>{
      const r=b.getBoundingClientRect();return r.x>0 && r.top>0 && r.bottom<innerHeight && r.width===44 && b.parentElement.contains(document.elementFromPoint(r.x+22,r.y+22))
    })""")
        ),
        "No clickable overlay",
    )


def download(d, button, ext, keyboard=False):
    if not keyboard:
        ActionChains(d).move_to_element(button.find_element("xpath", "..")).perform()
        assert button.is_displayed(), "Missing button on hover"
    left, bottom, overlaps = d.execute_script(
        """
      const b=arguments[0],r=b.getBoundingClientRect(),f=b.parentElement.getBoundingClientRect()
      const overlaps=[...document.querySelectorAll('button:not(.zen-save), img, a[href]')].some(el=>{
        const p=el.getBoundingClientRect()
        return p.width>0 && p.width<100 && p.height>0 && p.height<64 && p.right>r.left && p.left<r.right && p.top<r.bottom && p.bottom>r.top
      })
      return [r.left-f.left,f.bottom-r.bottom,overlaps]
    """,
        button,
    )
    avatar = d.execute_script('return !!arguments[0].closest("main header")', button)
    if avatar:
        assert abs(left - bottom) < 2 and left >= 12, (left, bottom)
        assert d.execute_script(
            """const b=arguments[0],r=b.getBoundingClientRect();return [1,22,43].every(x=>[1,22,43].every(y=>b.contains(document.elementFromPoint(r.left+x,r.top+y))))""",
            button,
        )
        d.find_element("css selector", "main header").screenshot(str(build / "avatar.png"))
    else:
        assert 5 <= left <= 8 and 5 <= bottom <= 125, (left, bottom)
    assert not overlaps, (left, bottom, overlaps)
    before = set(folder.iterdir())
    if keyboard:
        button.send_keys(Keys.ENTER)
    else:
        button.click()
    WebDriverWait(d, 135, poll_frequency=0.2).until(
        lambda _: (
            button.accessible_name in ["Download started", "Download unavailable. Click to retry"]
        )
    )
    assert button.accessible_name == "Download started", button.accessible_name

    def complete(_):
        new = set(folder.iterdir()) - before
        if len(new) == 1:
            f = new.pop()
            if f.suffix == "." + ext and f.stat().st_size > 1024:
                return f
        return None

    f = WebDriverWait(d, 60).until(complete, f"Expected one {ext} file")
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
    print("Downloaded", f.name, f.stat().st_size, tracks.strip(), flush=True)
    assert "mjpeg" in tracks if ext == "jpg" else "h264" in tracks and "aac" in tracks
    if "Dg8iFVLGEyq" in f.name:
        assert "1920,1080" in tracks
    if "DgqQpN8GCOh" in f.name and ext == "jpg":
        assert "1079,1429" in tracks
    return f.name


with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    options.set_preference("browser.download.dir", tmp)
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        wait = WebDriverWait(d, 12)
        try:
            addon = d.install_web_extension(str(build / "anysave.xpi"), permanent=False)
            assert addon.id == "zensave@dlgrv.com", addon.id
            print("Installed:", addon.id, flush=True)
            if "--states" in sys.argv:
                showcase(d)
            else:
                d.set_window_size(1280, 900)
                b = visit(d, "instagram/reel/DhBF_Q8B90c/")
                d.save_screenshot(str(build / "reel.png"))
                assert "DhBF_Q8B90c" in download(d, b, "mp4")
                b = visit(d, "instagram/p/DgqQpN8GCOh/")
                d.save_screenshot(str(build / "photo.png"))
                assert "DgqQpN8GCOh" in download(d, b, "jpg", True)
                right = b.rect["x"] + 44
                d.find_element("css selector", 'button[aria-label="Next"]').click()
                video = wait.until(
                    lambda w: w.execute_script(
                        """const b=document.querySelector('main li video')?.closest('li')?.querySelector('button.zen-save');if(!b)return;const r=b.getBoundingClientRect();return Math.abs(r.right-arguments[0])<2&&b""",
                        right,
                    )
                )
                assert "DgqQpN8GCOh-2" in download(d, video, "mp4")
                visit(d, "instagram/")
                tile = 'main a[href*="/reel/"] button.zen-save'
                b = wait.until(lambda w: w.find_elements("css selector", tile))[0]
                ActionChains(d).move_to_element(b).perform()
                d.save_screenshot(str(build / "grid.png"))
                b = d.find_element("css selector", tile)
                code = (
                    b.find_element("xpath", "./ancestor::a")
                    .get_attribute("href")
                    .strip("/")
                    .split("/")[-1]
                )
                assert code in download(d, b, "mp4")
                assert d.current_url.endswith("/instagram/")
                d.execute_script("window.scrollTo(0,0)")
                avatar = wait.until(
                    lambda w: w.find_elements("css selector", "main header button.zen-save")
                )[0]
                assert "avatar-instagram" in download(d, avatar, "jpg")
                b = visit(d, "instagram/reel/Dg8iFVLGEyq/")
                assert "Dg8iFVLGEyq" in download(d, b, "mp4")
                b = visit(d, "reels/DhBF_Q8B90c/")
                d.save_screenshot(str(build / "feed.png"))
                assert "DhBF_Q8B90c" in download(d, b, "mp4")
                b = visit(d, "instagram/reel/DhBF_Q8B90c/")
                assert d.execute_script("""let count=0;for(const s of document.querySelectorAll('script[type="application/json"]')) {
                  if(s.textContent.includes('DhBF_Q8B90c') && s.textContent.includes('video_dash_manifest')) {
                    s.textContent=JSON.stringify(JSON.parse(s.textContent,(k,v)=>['video_url','video_resources','video_versions'].includes(k)?undefined:v));count++
                  }
                }return count>0 && document.querySelector('main video').currentSrc.startsWith('blob:')""")
                assert "DhBF_Q8B90c" in download(d, b, "mp4")
        except Exception:
            d.save_screenshot(str(build / "failure.png"))
            print(
                "Page:",
                d.current_url,
                "Buttons:",
                [
                    (b.accessible_name, b.rect)
                    for b in d.find_elements("css selector", "button.zen-save")
                ][:6],
                "Downloads:",
                list(folder.iterdir()),
            )
            raise
