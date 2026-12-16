import os
import subprocess
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory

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

with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    options.set_preference("browser.download.dir", tmp)
    with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
        d.install_web_extension(str(build / "anysave.xpi"), permanent=False)
        d.set_window_size(1440, 980)
        wait = WebDriverWait(d, 15, poll_frequency=0.2)
        for name, path in [("tiktok-feed", ""), ("tiktok", "@scout2015/video/6718335390845095173")]:
            d.get("https://www.tiktok.com/" + path)
            try:
                b = wait.until(
                    lambda w: w.execute_script("""
                  for(const root of [document,...[...document.querySelectorAll('*')].map(e=>e.shadowRoot).filter(Boolean)]) {
                    const close=[...root.querySelectorAll('button,[role=button],div,span')].find(e=>e.childElementCount===0 && ['Decline optional cookies','Skip'].includes(e.textContent.trim()))
                    if(close){close.click();return}
                  }
                  const b=document.querySelector('article button.zen-save');if(!b)return
                  const r=b.getBoundingClientRect();return b.parentElement.contains(document.elementFromPoint(r.x+22,r.y+22)) && b
                """)
                )
                webdriver.ActionChains(d).move_to_element(b.find_element("xpath", "..")).perform()
                assert b.is_displayed()
                code = d.execute_script(
                    """const f=arguments[0].parentElement;return f.querySelector('[id^="xgwrapper-"]').id.split('-').pop()""",
                    b,
                )
                d.save_screenshot(str(build / (name + ".png")))
                b.click()
                WebDriverWait(d, 110, poll_frequency=0.15).until(
                    lambda _, b=b: b.get_attribute("data-state") in ["started", "error"]
                )
                assert b.get_attribute("data-state") == "started", b.accessible_name
                file = folder / ("TikTok-" + code + ".mp4")
                wait.until(
                    lambda _, file=file: (
                        file.exists()
                        and file.stat().st_size > 1024
                        and not list(folder.glob("*.part"))
                    )
                )
                tracks = subprocess.check_output(
                    [
                        "ffprobe",
                        "-v",
                        "error",
                        "-show_entries",
                        "stream=codec_name,width,height",
                        "-of",
                        "csv=p=0",
                        file,
                    ],
                    text=True,
                )
                print(file.name, file.stat().st_size, tracks.strip(), flush=True)
                assert "aac" in tracks and any(c in tracks for c in ["hevc", "h264", "av1"])
                if path:
                    assert code == "6718335390845095173" and "720,1280" in tracks
            except Exception:
                d.save_screenshot(str(build / "tiktok-failure.png"))
                print(
                    d.execute_script(
                        """return [location.pathname,document.querySelectorAll('article video').length,[...document.querySelectorAll('button.zen-save')].map(b=>[b.dataset.state,b.style.bottom]),!!document.querySelector('#captcha-verify-container-main-page')]"""
                    )
                )
                raise
