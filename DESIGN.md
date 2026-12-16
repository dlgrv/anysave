# anysave

## 0. Research Log

- Primary reference: the public Instagram Reel in Zen, inspected with Gecko. The 28px mute disc sits 12px from the lower right; the lower-left action shares its baseline when the corner is free. No page, panel or branded screen. Imagen unavailable; compared disc vs text label against live controls instead.
- Embedded shortlist: Apple, Vercel, Cal. Minimalist and Apple (upstream originals) informed a single native-sized target without text clutter. Instagram's circular media controls take precedence over rectangular web CTAs.
- Lazyweb: “photo viewer download button” and “video player download controls”, 16 hits, four inspected. Streamable and Krea anchor the action to the current media; Glass and Cloudinary were unrelated.
- StyleGallery super-center: center the glyph in its own grid. Instagram retains all scrolling. BeUI button-stateful and action-swap: stable target, change icon instead of resizing on feedback.

## 1. Atmosphere & Identity

A white line arrow lands in a tray, directly opposite the sound control. Use `[(↓)   media]` rather than `[Download   media]` to preserve the frame, especially in a three-column grid.

## 2. Color

White #fff on black #000 at 68% idle, 86% hover. Success uses the same ink with a check. Error #99293c with an exclamation. Keyboard focus white on black.

## 3. Typography

Native Zen tooltip, English accessible labels. No font loading or visible captions.

## 4. Spacing & Layout

44px target, centered 34px disc, 20px glyph, stroke 2 on a 24-unit grid. Target inset 6px from bottom/left. Raise it just above native tag controls or the author row in the Reels viewer, keeping a 6px gap. No layout changes. Skip small images and inline avatars. For an eligible Instagram profile photo in the page header, inset the button to fit the circular crop. Test 375, 768, 1280px.

## 5. Components

One native button per displayed media frame. Arrow (Download), open ring (Looking up media), check (Download started), exclamation (Retry). Only accept intentional clicks, Enter or Space. Announce status politely. Never replace a missing video with its poster.

## 6. Motion & Interaction

Press scale .97 over 120ms ease-out; busy rotation 800ms linear. No transition or rotation under reduced motion. Block repeat activation while awaiting handoff. Restore the arrow after 2s for handoff or 5s for failure.

## 7. Depth & Surface

Use translucent charcoal to adapt to the photo, with a 1px 16% white inset rim. Dual focus ring, 2px white plus 2px black. No other chrome.

## 8. Accessibility Constraints & Accepted Debt

Use native keyboard activation, visible focus, shape and status rather than color alone. Keep playback and navigation untouched. An icon-only action trades discoverability for image visibility; title and accessible name explain it. Zen owns transfer progress and cancellation. Recheck Instagram layout changes for overlap. No owned page, React runtime or SEO target; test directly in Zen rather than score a third-party route.
