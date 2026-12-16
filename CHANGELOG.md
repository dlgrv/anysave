# Changelog

## 0.5.1

- Match the selected carousel slide before comparing quality. Avoid using a shared poster, an unrelated caption link or an incomplete list of slides to pick a different file.
- Recognize responsive image candidates even when there is no space after a separator.
- Keep the download button busy when the same media scrolls out of view and back.
- Keep downloads in the source tab’s Firefox container. Firefox requires the `cookies` permission for this; anysave does not read cookie values.
- Check local downloads from click to file and verify the bundled library from the final release snapshot.

## 0.5.0

- Save the current photo or video from Instagram, TikTok and Threads with a button on the media. Use Tab to focus it or hover to reveal it.
- Keep the button clear of native controls and captions. TikTok captions no longer affect positioning on other sites.
- Validate the sending extension, site, media URL and filename before handing a download to Firefox.
- Rebuild the bundled media library from locked sources and check the package against its source archive.

Stories, Highlights, TikTok photos and grid downloads remain experimental. Some posts require a signed-in session. The check mark confirms that the browser accepted the download, not that the transfer finished.
