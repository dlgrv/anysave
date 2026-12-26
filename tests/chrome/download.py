import base64
import hashlib
import os
import ssl
import subprocess
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile

from selenium import webdriver
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loopback import Page, check_downloads, click, downloads, paths, setup

if not __debug__:
    raise SystemExit("Run browser checks without Python optimization")

build = Path(__file__).resolve().parents[2] / "build"


def tls(server, folder):
    key, cert = folder / "key.pem", folder / "cert.pem"
    params = [
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-days",
        "1",
    ]
    subprocess.run(
        ["openssl", "req", *params, "-subj", "/CN=loopback.invalid", "-keyout", key, "-out", cert],
        check=True,
        stderr=subprocess.PIPE,
    )
    public = subprocess.check_output(["openssl", "pkey", "-in", key, "-pubout", "-outform", "DER"])
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    return base64.b64encode(hashlib.sha256(public).digest()).decode()


def options_for(folder, server, addon):
    hosts = [
        "loopback.invalid",
        "www.instagram.com",
        "www.threads.com",
        "www.pinterest.com",
        "www.x.com",
        "pbs.twimg.com",
        "video.twimg.com",
        "i.pinimg.com",
        "v1.pinimg.com",
        "www.tiktok.com",
        "s.cdninstagram.com",
        "p16.tiktokcdn.com",
    ]
    rules = [f"MAP {host} 127.0.0.1:{server.server_port}" for host in hosts]
    options = webdriver.ChromeOptions()
    options.binary_location = os.environ["CHROME_BIN"]
    options.add_argument("--headless=new")
    options.add_argument(f"--user-data-dir={folder / 'profile'}")
    options.add_argument("--no-proxy-server")
    options.add_argument("--disable-background-networking")
    options.add_argument("--disable-quic")
    options.add_argument("--host-resolver-rules=" + ",".join([*rules, "MAP * ~NOTFOUND"]))
    options.add_argument("--ignore-certificate-errors-spki-list=" + tls(server, folder))
    options.add_argument(f"--load-extension={addon}")
    options.add_argument(f"--disable-extensions-except={addon}")
    options.add_experimental_option(
        "prefs",
        {
            "download.default_directory": str(folder / "downloads"),
            "download.prompt_for_download": False,
        },
    )
    return options


def check(driver, server, folder):
    wait = WebDriverWait(driver, 8, poll_frequency=0.1)
    driver.get("https://loopback.invalid/loopback")
    assert "/loopback" in server.seen and driver.title == "Local anysave fixture"
    for site, filename in downloads:
        driver.get(f"https://www.{site}.com{paths[site]}")
        click(driver, wait)
        output = folder / filename
        wait.until(lambda _, file=output: file.exists())
        assert output.read_bytes() == server.files["/second" + output.suffix], filename
        print("PASS: click, message and exact bytes:", filename)
    check_downloads(driver, server, folder)


with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Page) as server:
    folder = Path(tmp).resolve()
    addon = folder / "extension"
    with ZipFile(build / "anysave-chrome.zip") as package:
        package.extractall(addon)
    (folder / "downloads").mkdir()
    setup(server, folder)
    options = options_for(folder, server, addon)
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with webdriver.Chrome(
            service=Service(os.environ["CHROMEDRIVER"]), options=options
        ) as driver:
            print("Chrome", driver.capabilities["browserVersion"])
            check(driver, server, folder / "downloads")
    finally:
        server.shutdown()
