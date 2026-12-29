# PageLens Pro — installable offline PWA

PageLens converts photos of printed books, handwritten notes and diagram labels into editable text. Tesseract and PaddleOCR run locally. There are no accounts, API keys, paid OCR calls or application-imposed usage limits.

## Install on a phone or laptop with GitHub Pages

1. Extract the ZIP.
2. Create a GitHub repository for the app, for example `pagelens`. For a free public Pages deployment, choose a public repository.
3. Upload the **contents** of the extracted folder (including the complete `vendor/` folder). Keep `index.html`, `sw.js`, `manifest.webmanifest` and `.nojekyll` at the repository root.
4. Open the repository's Settings > Pages. Configure deployment from the `main` branch and `/ (root)`. Save.
5. Open the HTTPS link displayed in Pages.
6. Keep the page open until the app reports **Offline ready**. The first download includes both OCR engines and their models (about 39 MiB before HTTP compression).
7. On Android, tap **Install** in PageLens. If the browser offers its native installation prompt, accept it. Otherwise open the browser menu and select Install app or Add to Home screen. On iPhone/iPad use Safari's Share > Add to Home Screen. On desktop use Chrome or Edge's install command or address-bar install icon where available.

Open PageLens from the home screen or app launcher. Both recognition engines are available offline after the initial cache is complete.

## Long-term offline use

- Keep the original ZIP. You can rehost its static files on any compatible HTTPS static web host.
- The in-app Offline status identifies missing runtime files. Use Retry with an internet connection to restore them. Protect offline files requests persistent browser storage, when available.
- Browser storage eviction, clearing site data or changing browsers can remove offline files. Revisit the hosted site to restore them. Browser compatibility can change over time.
- If a new release is waiting, save your work and close all PageLens windows before reopening the app.
- Photos and text remain in the running app and are never sent to a server. They are temporary. Copy or save a TXT file before refreshing or closing.
- OCR can misread handwriting, numbers, diagrams, formulas or poorly lit text. Review results against your original image.

## Run / maintain the PWA locally

Opening index.html from a file manager cannot register the installable service worker. Serve the folder with a local HTTP server such as Python:

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open http://127.0.0.1:8000/ in a browser on that computer. A deployed site must use HTTPS. No build, npm install or server framework is needed to run this supplied package.

For any changes to app files, regenerate the service worker cache manifest before hosting the new version:

```sh
node build-pwa.cjs
```

All required assets are bundled. Third-party engine/model attribution is in `vendor/credits.txt` and the neighboring license files. The previous self-contained PageLens Pro HTML remains useful for local offline access without hosting.


## Mobile book scanning

Use Scan with camera on a phone or select one picture from the gallery. The camera button requests the rear camera through the system image picker. For a printed page, use Book mode. Put one flat page on a darker surface, avoid glare, keep the camera parallel and tap the words to focus. When the photo opens, drag the four handles to include the entire page. If the detected area is wrong, choose Full photo and adjust the corners. Rotate if required. Tap Read page and check Review lines. The Automatic reader retries uncertain printed pages with a different layout. Switch to PaddleOCR and rescan to compare if needed. Multiple gallery files are processed in a batch without the individual framing step.

To update an existing Pages installation, copy the contents of this archive to the existing site root, including capture.js, sw.js and vendor/. Save your notes, visit the site online and close every window of the old app. Reopen the site and confirm the Scan with camera button and Offline ready status. You can then use the installed icon offline.

## High accuracy update

Book mode starts in High accuracy. It runs the bundled English and line readers in sequence. The first reader also rechecks up to ten uncertain lines individually. The second reader processes a sharpened image. These extra steps use more battery and time. Select Fast auto before taking a photo if your phone is short on memory or if you need a quick scan.

Review lines highlights uncertain readings on the page. When two readings differ you can switch alternatives, then switch back. Repeated lines or previously edited text can require manual correction. Check unmatched lines before adding them, since one reader may split a line into two. Verify all numbers, citations, punctuation and mathematical notation against your original. Neither engine reconstructs missing or illegible writing.

After updating the hosted files, close all PageLens windows and reopen the site online. Check that High accuracy appears in Book mode. Wait for Offline ready before disconnecting.
