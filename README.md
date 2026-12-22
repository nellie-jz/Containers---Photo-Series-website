# containers.photo

- `public/` is the website: the homepage, the admin page and the original ten photos.
- `src/worker.js` is the backend that stores and publishes photos.
- `wrangler.jsonc` tells Cloudflare how to run both. Its `name` must match the project's name in Cloudflare (Workers & Pages).

## Setup

Cloudflare deploys every change to the `main` branch, and creates the photo storage on the first deploy.

The admin login needs a password. In Cloudflare, open Workers & Pages, then `containers`, then Settings. Under Variables and Secrets choose Add, pick the type Secret, name it `ADMIN_PASSWORD`, and enter a password of 12 characters or more. Press Deploy.

## Adding photos

Drop photos on the admin page (an exported white margin with a baked-in shadow is cropped off, since the site draws its own), drag the thumbnails into order, then press Publish. The live site can take about a minute to update.

## Opened plates

On touch screens, swiping sideways moves the row, which then settles centered. Holding a photo picks it up to move it, as dragging does with a mouse; that changes the order only for that visitor.

Clicking a photo on the homepage opens that plate as a 3D frame, with its info beside it. Anything left empty uses the text in `public/plate/info.js`. The info and the address for purchase inquiries are filled in under Edit plate info on the admin page, then published like everything else.

- `public/plate/view.js` opens and closes the plate and turns it with the cursor.
- `public/plate/plate3d.js` is the 3D frame, built to its real size in mm. It expects a photo of a 10 x 21 inch plate and cuts the two prints out of it. Photos in other shapes open flat.
- `public/plate/three.min.js` is three.js 0.186.1, bundled with esbuild to just the parts `plate3d.js` uses. Using another part of three.js there means rebuilding this file.

## Font

The site and the admin page are set in Calibri. Devices without it use Carlito, a free font with the same letter widths, from `public/fonts/`.
