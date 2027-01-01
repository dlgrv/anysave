# anysave privacy policy

On Instagram, TikTok, Threads, Pinterest and X (x.com and twitter.com), anysave reads the page locally to find photos and videos and show a download button. Browsing or hovering alone does not trigger requests from anysave.

When you select **Download**, anysave uses the page’s links and media metadata to find the item you chose. It may request the matching post from the site and check several versions of the file on Instagram, Facebook, TikTok or Pinterest media servers before downloading it.

On Instagram Stories and X, a script in the page reads the selected player’s media metadata locally. For an unavailable or expired Story link, anysave may request that same story page once using its username and story ID. On X, the browser downloads the file from `pbs.twimg.com` or `video.twimg.com`.

Those services receive your IP address and the requested URLs. Post URLs may include usernames and post IDs. Media URLs may include signatures supplied by the site. Your browser may send applicable cookies with these requests. Firefox requires the `cookies` permission to keep downloads in the same cookie store as the tab that requested them. anysave passes the store ID to Firefox, not to websites. It does not read or change cookie values or store login credentials. It sends no data to the developer and uses no analytics or external downloader.

Chrome does not request the `cookies` permission. It uses the `offscreen` permission to create temporary local file links for TikTok media and merged videos. The extension releases these links after the download starts or fails. If the background worker stops responding, they expire after five minutes.

anysave combines separate audio and video tracks locally. Your browser saves the file and manages download history. Filenames may include a post or story ID or an Instagram username. anysave keeps no separate download history.
