# Log & Text Pattern Extractor

A browser-based tool that turns unstructured logs into structured rows and columns using regular expressions with named capture groups.

[Live Demo](https://YOUR-USERNAME.github.io/YOUR-REPO/)

## Features

- Line-by-line regex extraction with named and numbered capture groups
- Flags `i`, `m`, and `s`, with inline error messages for invalid patterns
- Plain-English Pattern Breakdown of the regex
- Live preview with colored group highlights and All / Matched / Unmatched tabs
- Sortable, searchable table with a column summary (unique count and top 3 values)
- Export to CSV (UTF-8 BOM, RFC 4180 escaping) and JSON, plus Copy JSON
- Light and dark themes, drag-and-drop file loading (`.log`, `.txt`, `.csv`)
- Four built-in presets: Nginx/Apache access logs, application errors, contact and URL scraping, and key-value telemetry

## Screenshot

![Screenshot](docs/screenshot.png)

## Running Locally

No build step or dependencies are required. Open `index.html` directly in a browser, or serve the folder with any static server.

## Deploying to GitHub Pages

1. Push the repository to GitHub.
2. Go to **Settings -> Pages**.
3. Choose the `main` branch and the `/ (root)` folder, then click **Save**.
4. The site will be available at `https://YOUR-USERNAME.github.io/YOUR-REPO/`.

## Usage Walkthrough

1. Open the **Presets** dropdown and select **Nginx / Apache Access Logs**.
2. Inspect the **Pattern Breakdown** panel to see each token and capture group explained.
3. Switch between the **All**, **Matched**, and **Unmatched** tabs in the **Live Preview** panel.
4. Click the `status` column header in the **Extracted Table** to sort rows by status.
5. Click **Export CSV** to download the filtered and sorted results.

## Technical Highlights

- Highlights use regex match indices (the `d` flag) and paint by character position, so nested groups resolve correctly
- All text is HTML-escaped before rendering
- Zero-length matches are treated as unmatched
- CSV export escapes quotes, commas, and line breaks

## Known Limitations

- Matching is line by line, so multi-line records are not supported
- A catastrophic-backtracking regex can freeze the tab, because JavaScript cannot abort a regex without a Web Worker
- Very large inputs slow the browser; the preview is capped at 2,000 lines and the table display at 500 rows (exports include all rows)
- Table search matches the extracted column values, not the full line

## Future Ideas

- Run regex extraction in a Web Worker
- Shareable URLs
- Saved patterns

## Privacy

All processing happens in your browser. Logs are never uploaded anywhere.

## License

MIT
