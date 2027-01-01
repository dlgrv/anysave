import json
import os
from pathlib import Path
from shutil import which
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
css = """body{margin:0;background:#121416;color:white;font:15px sans-serif}main{display:grid;place-items:center;padding:8px}section,.frame,article,header,a{position:relative;display:block}section,article,a.tile{width:min(94vw,643px);height:320px}video,img{display:block;width:100%;height:100%;background:linear-gradient(135deg,#354657,#8a7366)}header{border-radius:50%;overflow:hidden}.guard{position:absolute;bottom:16px;left:16px;right:72px;height:44px;box-sizing:border-box;border:1px solid white;border-radius:22px;color:white;background:#0004;padding:11px 16px}.tag{height:28px;width:28px;padding:0;left:12px;bottom:12px}.caption{border:none;border-radius:0;height:96px}.full{inset:0;width:100%;height:100%}.bar{height:18px;left:0;bottom:0;right:0}"""
verify = """
const nodes=document.querySelectorAll('button.zen-save')
if(nodes.length!==1)return `count=${nodes.length}`
const b=nodes[0],r=b.getBoundingClientRect(),f=document.querySelector('video,img').getBoundingClientRect()
const guards=[...document.querySelectorAll('.guard')].filter(el=>el.checkVisibility({visibilityProperty:true,opacityProperty:!el.matches('.reserved')})).map(el=>el.getBoundingClientRect()).filter(p=>p.width&&p.height)
if(arguments[0])return r.width===0?'':`blocked but visible`
if(r.width!==44||r.height!==44)return `size ${r.width}x${r.height}`
if(r.left<f.left||r.right>f.right||r.top<f.top||r.bottom>f.bottom)return 'outside media'
for(const p of guards)if(p.left<r.right+5.9&&p.right>r.left-5.9&&p.top<r.bottom+5.9&&p.bottom>r.top-5.9)return `gap ${p.top-r.bottom}`
for(const x of [1,22,43])for(const y of [1,22,43])if(!b.contains(document.elementFromPoint(r.x+x,r.y+y)))return 'clipped or covered'
const disc=parseFloat(getComputedStyle(b,'::before').width)
const left=r.left-f.left+(r.width-disc)/2,bottom=f.bottom-r.bottom+(r.height-disc)/2
const instagram=document.body.dataset.site==='instagram'
const native=document.querySelector('.native:not([hidden])')
const expected=native?native.getBoundingClientRect().width:instagram?28:34
if(disc!==expected)return `disc ${disc} expected ${expected}`
if(instagram && getComputedStyle(b,'::before').boxShadow!=='none')return 'rim'
if(native){
 const box=native.getBoundingClientRect(), svg=native.querySelector('svg')
 if(getComputedStyle(b,'::before').backgroundColor!==getComputedStyle(native).backgroundColor)return 'background'
 if(getComputedStyle(b.querySelector('svg')).width!==getComputedStyle(svg).width)return 'icon'
 const center=r.left+r.width/2-f.left
 if(Math.abs(center-Math.min(box.left-f.left,f.right-box.right)-box.width/2)>0.6)return 'alignment'
 if(box.left>r.right&&Math.abs(r.bottom-r.height/2-box.bottom+box.height/2)>0.6)return 'baseline'
 return ''
}
if(document.querySelector('header'))return Math.abs(left-bottom)<1?'':`avatar ${left}/${bottom}`
const lowest=guards.some(p=>p.left<r.right+6 && p.right>r.left-6 && Math.abs(p.top-r.bottom-6)<1)
const margin=instagram?12:11
if(Math.abs(left-margin)>0.6||(!lowest && Math.abs(bottom-margin)>0.6))return `visible margins ${left}/${bottom}`
return ''
"""
errors = []
checks = []
with ZipFile(build / "anysave.xpi") as pkg:
    scripts = {}
    styles = {}
    for entry in json.loads(pkg.read("manifest.json"))["content_scripts"]:
        if entry.get("world") == "MAIN":
            continue
        (site,) = {Path(name).parent.name for name in entry["js"] if name.startswith("sites/")}
        scripts[site] = "\n".join(pkg.read(name).decode() for name in entry["js"])
        styles[site] = css + "\n".join(pkg.read(name).decode() for name in entry["css"])


def check(name, change="", blocked=False):
    if change:
        d.execute_script(change)
    d.execute_async_script(
        "const done=arguments[0];let n=5;function step(){if(n--)requestAnimationFrame(step);else done(true)}step()"
    )
    media = d.find_element("css selector", "video,img")
    webdriver.ActionChains(d, duration=35).move_to_element_with_offset(
        media, 10, 0
    ).move_to_element(media).perform()
    problem = d.execute_script(verify, blocked)
    if not problem and not blocked:
        button = d.find_element("css selector", "button.zen-save")
        center = d.execute_script(
            "const r=arguments[0].getBoundingClientRect();return [r.x+22,r.y+22]", button
        )
        webdriver.ActionChains(d, duration=65).move_to_element(button).perform()
        hit = d.execute_async_script(
            """const [button,center,done]=arguments
            requestAnimationFrame(()=>requestAnimationFrame(()=>done(
                button.contains(document.elementFromPoint(...center)) && getComputedStyle(button).opacity==='1'
            )))""",
            button,
            center,
        )
        if not hit:
            problem = "lost pointer on approach"
    if problem:
        errors.append((width, name, problem))
    if width == 768 and name in ["story", "avatar150", "tag", "tiktok", "gallery"]:
        d.find_element("css selector", "main").screenshot(str(build / ("layout-" + name + ".png")))
    checks.append((width, name))


def mount(path, html, tik=False):
    d.get('data:text/html,<base href="https://www.example.org/"><body></body>')
    site = "tiktok" if tik else "threads" if "/post/" in path else "instagram"
    if "/status/" in path:
        site = "x"
    if path.startswith("/pin/"):
        site = "pinterest"
    d.execute_script(
        """const location={pathname:arguments[0]};document.head.appendChild(document.createElement('style')).textContent=arguments[1];document.body.innerHTML=arguments[2];document.body.dataset.site=arguments[3];"""
        + scripts[site],
        path,
        styles[site],
        "<main>" + html + "</main>",
        site,
    )
    WebDriverWait(d, 3).until(lambda w: w.find_elements("css selector", "button.zen-save"))


def check_scroll_handoff():
    mount(
        "/p/abcd/",
        '<article><video></video></article><div style="height:200vh"></div>'
        '<script type="application/json">{"code":"abcd","media_type":2,'
        '"video_url":"https://x.cdninstagram.com/video.mp4"}</script>',
    )
    d.execute_script("""
        window.requests = 0
        window.browser = {runtime: {sendMessage: () => new Promise(resolve => {
            window.requests++
            window.complete = resolve
        })}}
    """)
    wait = WebDriverWait(d, 3, poll_frequency=0.03)
    selector = ("css selector", "button.zen-save")
    d.find_element(*selector).send_keys(webdriver.Keys.ENTER)
    wait.until(lambda w: w.execute_script("return window.requests === 1"))
    for state in ("busy", "started"):
        d.execute_script("window.scrollTo(0, innerHeight)")
        wait.until(lambda w: not w.find_elements(*selector))
        d.execute_script("window.scrollTo(0, 0)")
        button = wait.until(lambda w: w.find_element(*selector))
        actual = button.get_dom_attribute("data-state")
        button.send_keys(webdriver.Keys.ENTER)
        requests = d.execute_script("return window.requests")
        assert (actual, requests) == (state, 1), (state, actual, requests)
        if state == "busy":
            d.execute_script("window.complete(1)")
    d.execute_script("window.scrollTo(0, innerHeight)")
    wait.until(lambda w: not w.find_elements(*selector))
    d.execute_script("""
        document.querySelector('video').src = URL.createObjectURL(new Blob())
        window.scrollTo(0, 0)
    """)
    replacement = wait.until(lambda w: w.find_element(*selector))
    assert replacement.get_dom_attribute("data-state") == "idle", "State leaked to new source"
    replacement.send_keys(webdriver.Keys.ENTER)
    wait.until(lambda w: w.execute_script("return window.requests === 2"))
    checks.append((width, "scroll during download handoff"))


with webdriver.Firefox(service=Service(which("geckodriver")), options=options) as d:
    for width in [375, 768, 1280]:
        d.set_window_size(width + 238, 820)
        for _ in range(3):
            delta = width - d.execute_script("return innerWidth")
            if not delta:
                break
            d.set_window_size(d.get_window_size()["width"] + delta, 820)
        print("Viewport:", d.execute_script("return innerWidth"), flush=True)
        check_scroll_handoff()
        mount(
            "/user/status/1234567890123456789",
            '<article><a hidden href="https://x.com/user/status/1234567890123456789"></a>'
            '<video poster="https://pbs.twimg.com/ext_tw_video_thumb/456/pu/img/poster.jpg"></video>'
            '<button aria-hidden="true" style="position:absolute;inset:0;background:transparent;border:0"></button>'
            '<button class="guard tag">Play</button><div role="slider" class="guard bar" style="bottom:52px"></div></article>',
        )
        check("X player controls")
        check("X playback surface", 'document.querySelectorAll(".guard").forEach(e=>e.remove())')
        mount(
            "/pin/123456789/",
            '<meta property="og:url" content="https://www.pinterest.com/pin/123456789/">'
            '<meta property="og:video" content="https://v1.pinimg.com/test.mp4">'
            '<article><video preload="none" src="https://v1.pinimg.com/test.mp4"></video>'
            '<div role="slider" class="guard bar"></div></article>',
        )
        check("pinterest video controls")
        mount(
            "/tester/",
            '<header style="width:150px;height:150px"><img src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'/%3E#-19/"></header>',
        )
        for size in [150, 72, 110, 180]:
            check(
                "avatar" + str(size),
                f'const h=document.querySelector("header");h.style.width=h.style.height="{size}px"',
            )
        mount(
            "/stories/tester/123/",
            '<section><div class="frame"><video height="320" style="height:320px"></video></div><textarea class="guard">Reply to tester...</textarea></section>',
        )
        check("story")
        check("expanded reply", 'document.querySelector("textarea").style.height="112px"')
        check(
            "highlight",
            """document.querySelector('textarea').outerHTML='<div class="guard" contenteditable="true" style="height:88px">Reply</div>' """,
        )
        mount("/p/abcd/", '<article><video></video><button class="guard tag">T</button></article>')
        check("tag")
        check(
            "native tag",
            """const t=document.querySelector('.tag');t.classList.add('native');t.style.cssText='width:30px;height:30px;background:rgba(24,24,24,.7);border:0';t.innerHTML='<svg width="18" height="18"></svg>'""",
        )
        check(
            "native mute",
            """document.querySelector('.tag').style.cssText='left:auto;right:14px;bottom:10px;background:#333;border:0'""",
        )
        check("hidden control", "document.querySelector('.tag').hidden=true")
        check(
            "late controls",
            """document.querySelector('article').insertAdjacentHTML('beforeend','<div class="guard" role="button" style="bottom:48px">Author</div>')""",
        )
        check(
            "occupied",
            """document.querySelector('[role=button]').className='guard full';document.querySelector('[role=button]').style.bottom='0' """,
            True,
        )
        check("restored", """document.querySelectorAll('.guard').forEach(e=>e.remove())""")
        mount(
            "/reels/abcd/",
            '<article><video></video><div role="button" style="position:absolute;inset:1px"><a href="/creator/" class="guard">Creator</a></div></article>',
        )
        check("reel playback surface")
        mount(
            "/stories/highlights/123/",
            '<section><video></video><div role="textbox" class="guard" style="height:95px">Reply</div></section>',
        )
        check("highlights reply")
        mount(
            "/tester/",
            '<a href="/p/test/" class="tile"><img><span class="guard">1.3M views</span></a>',
        )
        check("gallery")
        mount(
            "/@test/video/6718335390845095173",
            '<article><section data-e2e="feed-video"><video></video><div class="guard caption" data-e2e="video-desc">Caption</div><div class="guard bar" role="slider"></div></section></article>',
            True,
        )
        check("tiktok")
        check("expanded caption", """document.querySelector('.caption').style.height='196px' """)
        mount(
            "/@test",
            '<a class="tile" href="/@test/video/6718335390845095173" style="position:relative"><img><strong class="guard" data-e2e="video-views">45K</strong></a>',
            True,
        )
        check("tiktok grid")
        check("tiktok grid clear", 'document.querySelector("strong").remove()')
        mount(
            "/@test/video/6718335390845095173",
            '<article><section data-e2e="feed-video"><video></video></section></article>',
            True,
        )
        check("tiktok video clear")
        mount(
            "/@test/photo/6718335390845095173",
            '<article><section data-e2e="browse-video"><img></section></article>',
            True,
        )
        check("tiktok photo clear")
        mount(
            "/@test/video/7713192854574746887",
            '<article role="dialog" data-browser-mode-open="true">'
            '<div class="frame" data-e2e="browse-video" style="margin:auto;width:180px;height:100%;z-index:0">'
            "<video></video></div>"
            '<div class="guard bar reserved" role="slider" style="height:56px;z-index:1"></div>'
            '<div class="guard caption reserved" data-e2e="browse-video-desc" style="bottom:56px;z-index:1">Caption</div>'
            "</article>",
            True,
        )
        check("tiktok profile viewer")
        check(
            "tiktok viewer with faded controls",
            """document.querySelectorAll('.guard').forEach(el=>el.style.opacity='0')""",
        )
        mount("/stories/tester/123/", "<section><video></video></section>")
        check("story clear")
        mount(
            "/stories/highlights/123/",
            '<section><video></video><textarea class="guard" style="display:none"></textarea></section>',
        )
        check("highlight hidden field")
        mount(
            "/@test/post/abcd1234",
            '<section role="dialog"><video></video><button class="guard tag" style="left:auto;right:12px">M</button></section>',
        )
        check("threads video with mute on right")
        check("threads clear", 'document.querySelector(".tag").remove()')
        check(
            "threads progress",
            """document.querySelector('section').insertAdjacentHTML('beforeend','<div role="slider" class="guard bar"></div>')""",
        )
        check("threads hidden progress", 'document.querySelector(".bar").style.opacity="0"')
        check("threads progress returns", 'document.querySelector(".bar").style.opacity="1"')
        check("threads progress removed", 'document.querySelector(".bar").remove()')
        check("threads inline baseline", 'document.querySelector("video").style.height="316px"')
        mount(
            "/p/abcd/",
            '<article><video></video><div role="slider" class="guard bar"></div></article>',
        )
        check("instagram progress")
        check("instagram clear", 'document.querySelector(".bar").remove()')
        check(
            "instagram side padding",
            'document.querySelector("video").style.cssText="margin-left:3px;width:calc(100% - 3px)"',
        )
        mount(
            "/p/abcd/",
            '<article><video></video><div data-e2e="video-desc" style="position:absolute;bottom:0;left:0;width:80px;height:60px;pointer-events:none"></div></article>',
        )
        check("instagram ignores unrelated TikTok metadata")
        mount(
            "/@test/post/abcd1234",
            '<style>section:not(:hover) .bar{opacity:0}</style><section role="dialog"><video></video><div role="slider" class="guard bar"></div></section>',
        )
        webdriver.ActionChains(d).move_to_element(
            d.find_element("css selector", "video")
        ).move_by_offset(0, 230).perform()
        d.execute_script('window.dispatchEvent(new Event("resize"))')
        check("threads controls on hover")
        mount(
            "/@test/post/abcd1234",
            "<style>video:not(:hover) + .bar{opacity:0}</style>"
            '<section role="dialog"><video></video><div role="slider" class="guard bar" style="height:40px"></div></section>',
        )
        check(
            "threads controls fade under pointer",
            """document.querySelector('video').addEventListener('pointerleave',()=>{
                document.querySelector('.bar').style.opacity='0'
            })""",
        )
        mount(
            "/p/abcd/",
            "<style>article button.zen-save { --anysave-target:52px; --anysave-inset:10px; --anysave-gap:9px }</style>"
            '<article><video></video><button class="guard tag" style="left:66px">T</button></article>',
        )
        geometry = d.execute_script("""
            const b = document.querySelector('.zen-save').getBoundingClientRect()
            const frame = document.querySelector('article').getBoundingClientRect()
            const tag = document.querySelector('.tag').getBoundingClientRect()
            return [b.width, b.height, b.left - frame.left, tag.top - b.bottom]
        """)
        assert geometry == [52, 52, 10, 9], geometry
        checks.append((width, "custom button geometry"))
print("Layout checks:", len(checks), "failures:", errors)
assert not errors
