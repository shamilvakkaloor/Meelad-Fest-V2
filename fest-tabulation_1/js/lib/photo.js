// Turning a pasted Google link into something an <img> tag can actually load.
//
// A normal Drive share URL points at a preview PAGE, not image bytes, so it
// renders as a broken image. Extracting the file id and rewriting it to the
// lh3 host fixes that — but only if the file is shared "Anyone with the link".

const DRIVE_ID = [
  /\/file\/d\/([A-Za-z0-9_-]{10,})/,
  /[?&]id=([A-Za-z0-9_-]{10,})/,
  /\/d\/([A-Za-z0-9_-]{10,})/
];

export function resolvePhotoLink(raw) {
  const link = String(raw || "").trim();
  if (!link) return { photoURL: null, photoSource: null, photoOriginalLink: null, photoLinkUnverified: false };

  if (/drive\.google\.com|docs\.google\.com/.test(link)) {
    for (const re of DRIVE_ID) {
      const m = link.match(re);
      if (m) {
        return {
          photoURL: `https://lh3.googleusercontent.com/d/${m[1]}`,
          photoSource: "externalLink",
          photoOriginalLink: link,
          photoLinkUnverified: false
        };
      }
    }
  }

  // Google Photos share links do not resolve to a stable image URL — they
  // expire and redirect to a viewer. Stored, but flagged rather than trusted.
  const unverified = /photos\.google\.com|photos\.app\.goo\.gl/.test(link) || !/^https?:\/\//.test(link);
  return {
    photoURL: link,
    photoSource: "externalLink",
    photoOriginalLink: link,
    photoLinkUnverified: true,
    warning: unverified
      ? "Google Photos links usually stop working. A Google Drive link shared with \"Anyone with the link\" is reliable."
      : "This link type could not be verified. It may not display."
  };
}

export const PHOTO_HELP =
  'Paste a Google Drive link. In Drive: Share → General access → "Anyone with the link" → Viewer. Private files will not display.';
