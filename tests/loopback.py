import json
import subprocess
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit

from selenium import webdriver
from selenium.webdriver.support.ui import WebDriverWait

cdn = "https://s.cdninstagram.com"
tik = "https://p16.tiktokcdn.com"
tiktok = "https://www.tiktok.com"

paths = {
    "instagram": "/p/album/",
    "threads": "/@user/post/album",
    "tiktok": "/@user/photo/1234567890123",
}
downloads = [
    ("instagram", "Instagram-album-2.mp4"),
    ("threads", "Threads-album-2.mp4"),
    ("tiktok", "TikTok-1234567890123-2.jpg"),
]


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


def click(d, wait, state="started", keyboard=False):
    media = d.find_element("css selector", "img,video")
    webdriver.ActionChains(d).move_to_element(media).perform()
    button = wait.until(lambda w: w.find_element("css selector", "button.zen-save"))
    if keyboard:
        button.send_keys(webdriver.Keys.ENTER)
    else:
        wait.until(
            lambda w: w.execute_script(
                "const b=arguments[0],r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))",
                button,
            )
        )
        button.click()
    wait.until(lambda _, b=button: b.get_attribute("data-state") in ["started", "error"])
    assert button.get_attribute("data-state") == state, (d.current_url, button.accessible_name)
    if state == "error":
        assert button.accessible_name == button.get_attribute("title")
        assert button.accessible_name.startswith(
            ("E01:", "E02:", "E03:", "E04:", "E05:", "E06:", "E07:", "E08:")
        )
    else:
        assert button.accessible_name == "Download started"
    return button


def split_page(code, story_id=None):
    audio = "audio" if code == "merged" else "broken"
    manifest = f"""<MPD><Period>
        <AdaptationSet mimeType="video/mp4"><Representation width="640" height="360">
        <BaseURL>{cdn}/video.mp4</BaseURL></Representation></AdaptationSet>
        <AdaptationSet mimeType="audio/mp4"><Representation bandwidth="64000">
        <BaseURL>{cdn}/{audio}.mp4</BaseURL></Representation></AdaptationSet>
        </Period></MPD>"""
    item = (
        {"pk": story_id, "dash_info": {"video_dash_manifest": manifest}}
        if story_id
        else {"code": code, "media_type": 2, "video_dash_manifest": manifest}
    )
    if code == "fallback":
        item["video_versions"] = [{"url": f"{cdn}/full.mp4", "width": 320, "height": 180}]
    return document('<video preload="none"></video>', item)


patterns = {
    "instagram": ["/p/*", "/reels/*", "/reel/*", "/profile/*", "/stories/*"],
    "threads": ["/@user/post/*"],
    "pinterest": ["/pin/*"],
    "x": ["/user/status/*", "/home*"],
    "tiktok": ["/@user/photo/*", "/@user/video/*", "/foryou*", "/following*"],
}


def photo(n):
    return {
        "media_type": 1,
        "image_versions2": {
            "candidates": [
                {"url": f"{cdn}/preview{n}.jpg", "width": 160, "height": 200},
                {"url": f"{cdn}/{n}.jpg", "width": 3200, "height": 4000},
            ]
        },
    }


def video():
    return {
        "media_type": 2,
        "video_versions": [{"url": cdn + "/full.mp4", "width": 640, "height": 360}],
    }


def document(media, record=None, tag="article"):
    return f"""<style>article,li,a,header,img,video{{display:block;position:relative;width:320px;height:320px;margin:auto}}</style>
        <script type="application/json" id="SIGI_STATE">{json.dumps(record)}</script>
        <main><{tag} role="dialog">{media}</{tag}></main>""".encode()


def pages():
    player = '<video preload="none"></video>'
    preview = f'<img src="{cdn}/preview1.jpg">'
    album = [photo(i) for i in range(1, 5)]
    tik_id = "1234567890123456789"
    tik_record = {
        "ItemModule": {
            tik_id: {
                "id": tik_id,
                "video": {"playAddr": {"urlList": [tik + "/invalid.html", tik + "/tik.mp4"]}},
            }
        }
    }
    return {
        "/home": document(
            '<section style="position:relative"><img src="https://pbs.twimg.com/media/second?format=jpg&name=small">'
            '<a style="position:absolute;inset:0;z-index:10" href="https://x.com/user/status/1234567890123456789/photo/2"></a></section>'
            '<img src="https://pbs.twimg.com/profile_images/123/avatar.jpg">'
        ),
        "/user/status/1234567890123456790": document(
            '<section style="position:relative"><video preload="none" poster="https://pbs.twimg.com/ext_tw_video_thumb/456/pu/img/poster.jpg"></video>'
            '<button aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%"></button></section>'
            '<a href="https://x.com/user/status/1234567890123456790"><time></time></a>'
        ),
        "/user/status/1234567890123456791": document(
            '<a href="https://twitter.com/user/status/1234567890123456791/video/1">'
            '<video preload="none" src="https://video.twimg.com/tweet_video/loop.mp4"></video></a>'
        ),
        "/user/status/1234567890123456792": document(
            '<video poster="https://pbs.twimg.com/amplify_video_thumb/789/img/poster.jpg" preload="none" '
            'src="https://video.twimg.com/amplify_video/789/pl/movie.m3u8"></video>'
            '<a style="display:none" href="https://x.com/user/status/1234567890123456792"><time></time></a>'
        ),
        "/p/four/": document(
            f'<li style="transform:translateX(0px)">{preview}</li>',
            {"media_type": 8, "code": "four", "carousel_media": album},
        ),
        "/p/fresh/": document(preview, {"code": "fresh", **photo(4)}),
        "/p/grid/": document(preview, {"code": "grid", "media_type": 8, "carousel_media": album}),
        "/profile/": document(f'<a href="/p/grid/"><img src="{cdn}/preview3.jpg"></a>'),
        "/profile/reels/": document(
            f'<img src="{cdn}/t51-19/preview.jpg">',
            {
                "username": "profile",
                "hd_profile_pic_url_info": {"url": cdn + "/2.jpg", "width": 640, "height": 640},
            },
            "header",
        ),
        "/stories/user/1234567890123456789/": document(
            player, {"pk": "1234567890123456789", **video()}
        ),
        "/stories/highlights/123/": document(preview, photo(1)),
        "/stories/user/1234567890123456790/": split_page("merged", "1234567890123456790"),
        "/reels/clip/": document(f'<li style="display:none"></li><li>{player}</li>'),
        "/reel/clip/": document(player, {"code": "clip", **video()}),
        "/reels/renew/": document(
            player, {"code": "renew", "video_url": cdn + "/old.mp4?oe=6000abcd"}
        ),
        "/reel/renew/": document(player, {"code": "renew", **video()}),
        "/reel/gone/": document(
            player, {"code": "gone", "video_url": cdn + "/old.mp4?oe=6000abcd"}
        ),
        "/p/retry/": document(player),
        "/@user/post/image/media": document(
            preview, {"code": "image", "media_type": 8, "carousel_media": [photo(2), photo(1)]}
        ),
        "/@user/post/missing": document(
            preview, {"code": "missing", "media_type": 8, "carousel_media": [photo(2), photo(3)]}
        ),
        "/@user/post/plain": document(player, {"code": "plain", **video()}),
        **{f"/@user/post/{code}": split_page(code) for code in ["merged", "fallback", "error"]},
        "/foryou/grid": document('<a href="/@user/video/1234567890124"><img></a>'),
        "/@user/video/1234567890124": document(
            player,
            {
                "ItemModule": {
                    "1234567890124": {
                        "id": "1234567890124",
                        "video": {"playAddr": tik + "/tik.mp4"},
                    }
                }
            },
        ),
        "/foryou/photos": document('<a href="/@user/photo/1234567890123"><img></a>'),
        "/foryou": document(f'<div id="xgwrapper-{tik_id}">{player}</div>', tik_record),
        "/following": document(
            '<div id="stories-player">'
            '<section id="media-card-0" data-player-item-id="1234567890125"'
            ' style="position:relative;width:320px;height:320px">'
            f'{player}<a style="display:none" href="/@user"><span data-e2e="video-author-uniqueid"></span></a>'
            "</section></div>",
            tag="div",
        ),
        "/@user/video/1234567890125": document(
            player,
            {
                "ItemModule": {
                    "1234567890125": {
                        "id": "1234567890125",
                        "story": {},
                        "video": {"playAddr": tik + "/tik.mp4"},
                    }
                }
            },
        ),
        "/@user/video/1234567890999": document(
            player,
            {
                "ItemModule": {
                    "1234567890999": {
                        "id": "1234567890999",
                        "video": {"playAddr": tik + "/invalid.html"},
                    }
                }
            },
        ),
    }


pin_image = "987654321012345678"
pin_video = "987654321012345679"
pin_hls = "987654321012345680"
pin_preview = "/736x/aa/bb/cc/aabbcc.jpg"
pin_original = "/originals/aa/bb/cc/aabbcc.jpg"
pin_clip = "/videos/mc/720p/aa/bb/cc/aabbcc.mp4"


def pinterest_page(pin_id):
    preview = f"https://i.pinimg.com{pin_preview}"
    original = f"https://i.pinimg.com{pin_original}"
    record = {
        "id": pin_id,
        "privacy": "public",
        "images": {"736x": {"url": preview}, "orig": {"url": original}},
    }
    media = f'<img src="{preview}">'
    if pin_id != pin_image:
        playlist = {"url": "https://v1.pinimg.com/videos/mc/hls/clip.m3u8"}
        variants = {"HLS": playlist}
        if pin_id == pin_video:
            variants["V_720P"] = {"url": f"https://v1.pinimg.com{pin_clip}"}
        record.update(is_video=True, videos={"video_list": variants})
        media = f'<video poster="{preview}" src="{playlist["url"]}" preload="none"></video>'
    return f"""<style>article,img,video{{display:block;width:320px;height:320px;position:relative}}</style>
        <script type="application/json" id="__PWS_INITIAL_PROPS__">{json.dumps({"initialReduxState": {"pins": {pin_id: record}}})}</script>
        <article>{media}</article>
        <article><img src="https://i.pinimg.com/736x/related.jpg"></article>
    """.encode()


def fixtures(folder):
    video = folder / "video.mp4"
    audio = folder / "audio.mp4"
    sources = ["-f", "lavfi", "-i", "color=s=640x360:d=1", "-f", "lavfi", "-i", "sine=d=1"]
    encode_video = ["-map", "0:v", "-c:v", "libx264", "-bf", "0"]
    encode_audio = ["-map", "1:a", "-c:a", "aac"]
    subprocess.run(
        ["ffmpeg", "-v", "error", *sources, *encode_video, video, *encode_audio, audio], check=True
    )
    full = folder / "full.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-i", video, "-i", audio, "-c", "copy", full], check=True
    )
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=3200x4000:rate=1",
            "-frames:v",
            "4",
            "-q:v",
            "8",
            folder / "%d.jpg",
        ],
        check=True,
    )
    return {
        **{f"/{i}.jpg": (folder / f"{i}.jpg").read_bytes() for i in range(1, 5)},
        "/full.mp4": full.read_bytes(),
        "/tik.mp4": full.read_bytes(),
        "/invalid.html": b"<html>Login required</html>",
        "/loopback": b"<title>Local anysave fixture</title>",
        **{path: page(site) for site, path in paths.items()},
        **{f"/p/{code}/": split_page(code) for code in ["merged", "fallback", "error"]},
        "/video.mp4": video.read_bytes(),
        "/audio.mp4": audio.read_bytes(),
        "/broken.mp4": b"invalid track",
        "/second.mp4": b"progressive video",
        "/first.jpg": (folder / "1.jpg").read_bytes(),
        "/second.jpg": b"\xff\xd8\xff" + bytes(range(256)) * 4096,
    }


class Page(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        body = self.server.files.get(path)
        if body is None:
            self.send_error(404)
            return
        if self.server.firefox and path in ("/second.jpg", "/second.mp4"):
            body = b"\xff\xd8\xff" + self.headers.get("Cookie", "").encode()
        if (
            not self.server.firefox
            and path in ("/second.jpg", "/tik.mp4", "/invalid.html")
            and self.headers.get("Origin") != tiktok
        ):
            self.send_error(403)
            return
        self.server.seen.add(path)
        self.send_response(200)
        if self.server.firefox:
            self.send_header(
                "Content-Security-Policy",
                "default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'",
            )
        self.send_header(
            "Access-Control-Allow-Origin", tiktok if self.headers.get("Origin") == tiktok else "*"
        )
        self.send_header("Access-Control-Allow-Credentials", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Type", "text/html" if path in self.server.pages else "application/octet-stream"
        )
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def setup(server, folder, firefox=False):
    server.firefox = firefox
    server.seen = set()
    server.files = fixtures(folder)
    server.pages = {
        path
        for path in server.files
        if path.endswith("/") or path in paths.values() or path == "/loopback"
    }
    documents = pages()
    server.pages.update(documents)
    server.files.update(documents)
    for pin_id in [pin_image, pin_video, pin_hls]:
        path = f"/pin/{pin_id}/"
        server.pages.add(path)
        server.files[path] = pinterest_page(pin_id)
    server.files[pin_preview] = server.files["/1.jpg"]
    server.files[pin_original] = server.files["/2.jpg"]
    server.files[pin_clip] = server.files["/full.mp4"]
    server.files["/media/second"] = server.files["/2.jpg"]
    server.files["/ext_tw_video/456/pu/vid/1280x720/clip.mp4"] = server.files["/full.mp4"]
    server.files["/tweet_video/loop.mp4"] = server.files["/video.mp4"]


def check_downloads(driver, server, folder, origin=None):
    wait = WebDriverWait(driver, 12, poll_frequency=0.1)

    def visit(site, path):
        driver.get((origin or f"https://www.{site}.com") + path)
        server.seen.clear()

    def split(site, code, story_id=None):
        path = f"/p/{code}/" if site == "instagram" else f"/@user/post/{code}"
        visit(site, f"/stories/user/{story_id}/" if story_id else path)
        name = f"story-{story_id}" if story_id else code
        output = folder / f"{site.title()}-{name}.mp4"
        button = click(driver, wait, "error" if code == "error" else "started")
        if code == "error":
            assert button.accessible_name.startswith("E05:")
        audio = "/audio.mp4" if code == "merged" else "/broken.mp4"
        assert {audio, "/video.mp4"} <= server.seen, server.seen
        if code != "error":
            wait.until(lambda _, file=output: file.exists())
        if code == "merged":
            decode = ["-map", "0:v", "-map", "0:a", "-f", "null", "-"]
            subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", output, *decode], check=True)
        elif code == "fallback":
            assert output.read_bytes() == server.files["/full.mp4"]
        else:
            assert not output.exists()
        print("PASS: split video and audio:", site, name)

    split("instagram", "merged", "1234567890123456790")
    for site in ["instagram", "threads"]:
        for code in ["merged", "fallback", "error"]:
            split(site, code)

    def save(name, resource, keyboard=False):
        before = set(folder.iterdir())
        click(driver, wait, keyboard=keyboard)

        def saved(_):
            files = [
                f
                for f in folder.glob(name)
                if f not in before and f.stat().st_size == len(server.files[resource])
            ]
            return files and files[0]

        output = wait.until(saved, name)
        assert output.read_bytes() == server.files[resource], name
        assert set(folder.iterdir()) - before == {output}, name
        print("PASS:", output.name)

    visit("x", "/home")
    save("X-1234567890123456789-2.jpg", "/media/second")
    assert len(driver.find_elements("css selector", "button.zen-save")) == 1
    visit("x", "/user/status/1234567890123456790")
    driver.execute_script("""
        document.querySelector('main').insertAdjacentHTML('beforeend', `
            <article id="reply" style="position:absolute;left:0;top:0;width:128px;height:128px">
                <a style="width:128px;height:128px" href="https://x.com/other/status/987654321/photo/1">
                    <img style="width:128px;height:128px" src="https://pbs.twimg.com/media/second?format=jpg&name=small">
                </a>
            </article>`)
        const video = document.querySelector('video')
        video.src = URL.createObjectURL(new Blob())
        video.parentElement.__reactFiber$fixture = {return: {memoizedProps: {
            mediaPermalink: 'https://x.com/user/status/1234567890123456790/video/2',
            poster: video.poster,
            progressiveSrc: 'https://video.twimg.com/ext_tw_video/456/pu/vid/1280x720/clip.mp4?tag=1',
            src: 'https://video.twimg.com/ext_tw_video/456/pl/stream.m3u8'
        }}}
    """)
    save("X-1234567890123456790-2.mp4", "/ext_tw_video/456/pu/vid/1280x720/clip.mp4")
    assert not driver.find_elements("css selector", "#reply button.zen-save"), "Unrelated reply"
    visit("x", "/user/status/1234567890123456791")
    save("X-1234567890123456791.mp4", "/tweet_video/loop.mp4", keyboard=True)

    for pin_id, resource in [(pin_image, pin_original), (pin_video, pin_clip)]:
        visit("pinterest", f"/pin/{pin_id}/")
        save(f"Pinterest-{pin_id}{resource[-4:]}", resource)
        assert len(driver.find_elements("css selector", "button.zen-save")) == 1
    visit("pinterest", f"/pin/{pin_hls}/")
    driver.execute_async_script(
        "const done=arguments[0]; requestAnimationFrame(() => requestAnimationFrame(done))"
    )
    assert not driver.find_elements("css selector", "button.zen-save")

    visit("instagram", "/p/four/?utm_source=ig_web_copy_link&img_index=1")
    assert len({server.files[f"/{i}.jpg"] for i in range(1, 5)}) == 4
    for i in range(1, 5):
        if i > 1:
            button = driver.find_element("css selector", "button.zen-save")
            driver.execute_script(
                """const li=document.querySelector('li'), n=arguments[0];
                history.pushState({},'', '?img_index='+n);
                li.style.transform=`translateX(${(n-1)*320}px)`;
                li.parentElement.style.transform=`translateX(-${(n-1)*320}px)`;
                li.querySelector('img').src=arguments[1]""",
                i,
                f"{cdn}/preview{i}.jpg",
            )
            wait.until(
                lambda w, button=button: (
                    w.execute_script(
                        'const b = document.querySelector("button.zen-save");'
                        'return b?.dataset.state === "idle" ? b : null;'
                    )
                    not in (None, button)
                )
            )
        suffix = "" if i == 1 else f"-{i}"
        save(f"Instagram-four{suffix}.jpg", f"/{i}.jpg")

    driver.execute_script("""history.pushState({},'', '/p/fresh/');
        document.querySelector('article').removeAttribute('style');
        document.querySelector('article').innerHTML='<img>' """)
    save("Instagram-fresh.jpg", "/4.jpg")
    assert "/p/fresh/" in server.seen

    for site, path, name, asset in [
        ("instagram", "/profile/", "Instagram-grid.jpg", "/1.jpg"),
        ("instagram", "/profile/reels/", "Instagram-avatar-profile.jpg", "/2.jpg"),
        (
            "instagram",
            "/stories/user/1234567890123456789/",
            "Instagram-story-1234567890123456789.mp4",
            "/full.mp4",
        ),
        ("instagram", "/stories/highlights/123/", "Instagram-story-*.jpg", "/1.jpg"),
        ("instagram", "/reels/clip/", "Instagram-clip.mp4", "/full.mp4"),
        ("instagram", "/reels/renew/", "Instagram-renew.mp4", "/full.mp4"),
        ("threads", "/@user/post/image/media", "Threads-image-2.jpg", "/1.jpg"),
        ("threads", "/@user/post/plain", "Threads-plain.mp4", "/full.mp4"),
        ("tiktok", "/foryou/grid", "TikTok-1234567890124.mp4", "/tik.mp4"),
        ("tiktok", "/foryou/photos", "TikTok-1234567890123.jpg", "/first.jpg"),
        ("tiktok", "/foryou", "TikTok-1234567890123456789.mp4", "/tik.mp4"),
        ("tiktok", "/following?story_id=1234567890124", "TikTok-1234567890125.mp4", "/tik.mp4"),
    ]:
        visit(site, path)
        save(name, asset)
        if path == "/foryou":
            assert "/invalid.html" in server.seen
        if path.startswith("/reels/"):
            assert path.replace("/reels/", "/reel/") in server.seen

    visit("instagram", "/stories/user/1234567890123456789/")
    driver.execute_script("""
        document.querySelector('script').textContent = '[]'
        history.replaceState({}, '', '/stories/_test_user_/4054123456789000123/')
        const video = document.querySelector('video')
        video.src = URL.createObjectURL(new Blob())
        video.__reactFiber$fixture = {return:{memoizedProps:{media:{
            pk:'4054123456789000123', user:{username:'_test_user_'},
            video_versions:[{url:'https://s.cdninstagram.com/full.mp4',width:640,height:360}]
        }}}}
    """)
    save("Instagram-story-4054123456789000123.mp4", "/full.mp4")
    assert "/stories/_test_user_/4054123456789000123/" not in server.seen
    driver.execute_script("""
        history.replaceState({}, '', '/stories/_test_user_/4054123456789000124/')
        const video = document.querySelector('video')
        video.__reactFiber$fixture.return.memoizedProps.media.pk = '4054123456789000124'
        video.__reactFiber$fixture.return.memoizedProps.media.video_versions[0].url =
            'https://s.cdninstagram.com/video.mp4'
    """)
    wait.until(lambda w: w.find_element("css selector", 'button.zen-save[data-state="idle"]'))
    save("Instagram-story-4054123456789000124.mp4", "/video.mp4")
    driver.execute_script("""
        history.replaceState({}, '', '/stories/_test_user_/4054123456789000125/')
    """)
    wait.until(lambda w: w.find_element("css selector", 'button.zen-save[data-state="idle"]'))
    before = set(folder.iterdir())
    assert click(driver, wait, "error").accessible_name.startswith("E02:")
    assert set(folder.iterdir()) == before

    visit("tiktok", "/foryou/grid")
    driver.execute_script("""
        history.replaceState({}, '', '/@user')
        document.querySelector('a').onclick = event => {
            event.preventDefault()
            history.pushState({}, '', '/@user/video/7713192854574746887')
            document.querySelector('main').innerHTML = `
                <article role="dialog" data-browser-mode-open="true">
                    <div data-e2e="browse-video" style="position:relative;z-index:0"><video></video></div>
                    <div class="browser-mode-video-control" style="position:absolute;inset:auto 0 28px;height:24px;z-index:1">
                        <div role="slider" style="height:100%"></div>
                    </div>
                </article>`
        }
        document.querySelector('script').textContent = JSON.stringify({ItemModule: {
            '7713192854574746887': {id:'7713192854574746887',video:{playAddr:'https://p16.tiktokcdn.com/tik.mp4'}}
        }})
    """)
    driver.find_element("css selector", "a").click()
    save("TikTok-7713192854574746887.mp4", "/tik.mp4")
    assert driver.execute_script("""
        const bar = document.querySelector('[role=slider]'), r = bar.getBoundingClientRect()
        return bar === document.elementFromPoint(r.left+28, r.top+12)
    """)

    for site, path, code in [
        ("x", "/user/status/1234567890123456792", "E01"),
        ("instagram", "/reel/gone/", "E03"),
        ("threads", "/@user/post/missing", "E02"),
        ("tiktok", "/@user/video/1234567890999", "E01"),
        ("instagram", "/p/retry/", "E01"),
    ]:
        visit(site, path)
        before = set(folder.iterdir())
        button = click(driver, wait, "error")
        assert button.accessible_name.startswith(code + ":"), button.accessible_name
        assert set(folder.iterdir()) == before, path
        print("PASS: no download:", path)
    driver.execute_script(
        'document.querySelector("script").textContent=arguments[0]',
        json.dumps({"code": "retry", **video()}),
    )
    save("Instagram-retry.mp4", "/full.mp4", keyboard=True)
