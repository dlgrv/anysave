import os
from pathlib import Path
from shutil import which
from zipfile import ZipFile

from selenium import webdriver
from selenium.webdriver.firefox.service import Service

if not __debug__:
    raise SystemExit("Run browser checks without Python optimization")

build = Path(__file__).resolve().parents[2] / "build"
with ZipFile(build / "anysave.xpi") as pkg:
    media = pkg.read("shared/media.js").decode()
options = webdriver.FirefoxOptions()
options.binary_location = os.getenv("ZEN_BIN", "/Applications/Zen.app/Contents/MacOS/zen")
options.add_argument("-headless")
with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
    d.get("data:text/html,<main></main>")
    result = d.execute_script(
        media
        + """
      if (typeof resolveMedia !== 'function') return []
      const cdn='https://x.cdninstagram.com/'
      const manifest=`<MPD><Period><AdaptationSet mimeType="video/mp4">
        <Representation width="4000" height="4000"><BaseURL>https://example.com/wrong.mp4</BaseURL></Representation>
        <Representation width="720" height="1280"><BaseURL>${cdn}small.mp4</BaseURL></Representation>
        <Representation width="1080" height="1920" bandwidth="1000"><BaseURL>${cdn}medium.mp4</BaseURL></Representation>
        <Representation width="1080" height="1920" bandwidth="2000"><BaseURL>${cdn}best.mp4?x=1&amp;y=2</BaseURL></Representation>
      </AdaptationSet><AdaptationSet mimeType="audio/mp4">
        <Representation bandwidth="64"><BaseURL>${cdn}low.mp4</BaseURL></Representation>
        <Representation bandwidth="128"><BaseURL>${cdn}audio.mp4</BaseURL></Representation>
      </AdaptationSet></Period></MPD>`
      const item={video_dash_manifest:manifest,video_versions:[{url:cdn+'small.mp4?full',width:720,height:1280}]}
      return [resolveMedia([item],'video'),resolveMedia([{...item,video_versions:[{url:cdn+'best.mp4?full'}]}],'video'),resolveMedia([{...item,video_dash_manifest:manifest.replaceAll('audio/mp4','unavailable')}],'video'),resolveMedia([{video_dash_manifest:manifest}],'video')]
    """
    )
    assert len(result) == 4, "Missing DASH selection"
    assert result[0]["url"] == "https://x.cdninstagram.com/best.mp4?x=1&y=2", result
    assert result[0]["audio"] == "https://x.cdninstagram.com/audio.mp4"
    assert result[0]["fallback"] == "https://x.cdninstagram.com/small.mp4?full"
    assert result[1]["url"] == "https://x.cdninstagram.com/best.mp4?full" and not result[1].get(
        "audio"
    )
    assert result[2]["url"] == "https://x.cdninstagram.com/small.mp4?full"
    assert result[3]["url"] == result[0]["url"] and result[3]["audio"] == result[0]["audio"]
    print(
        f"PASS: {d.capabilities['browserName']} {d.capabilities['browserVersion']} chose highest "
        "resolution, highest video and audio bitrates, and safe progressive fallback"
    )
