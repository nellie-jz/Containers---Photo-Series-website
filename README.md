# containers.photo

- `public/` is the website: the homepage, the admin page and the original ten photos.
- `src/worker.js` is the backend that stores and publishes photos.
- `wrangler.jsonc` tells Cloudflare how to run both. Its `name` must match the project's name in Cloudflare (Workers & Pages).

## Setup

Cloudflare deploys every change to the `main` branch, and creates the photo storage on the first deploy.

The admin login needs a password. In Cloudflare, open Workers & Pages, then `containers`, then Settings. Under Variables and Secrets choose Add, pick the type Secret, name it `ADMIN_PASSWORD`, and enter a password of 12 characters or more. Press Deploy.

## Adding photos

Drop photos on the admin page (an exported white margin with a baked-in shadow is cropped off, since the site draws its own), drag the thumbnails into order, then press Publish. The live site can take about a minute to update.
