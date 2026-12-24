# Images of the items

Each item can show an image: on the owner's lists, in the preview, and on the page the family opens.
The owner does nothing for most of them: when an item is added with a link, the worker takes **up to
four images from the page** and the item shows the first. The owner can then pick another one, add
their own (a file of the device, the address of an image, or an image pasted from the clipboard),
and frame it.

![The image of an item: the one shown, its frame, the page's images and sending one's own](images/app-item-image.png)

Images are optional: they need a place for the files, **a volume or an S3 bucket**, and imgproxy
(see [Set-up](#set-up)). Without them, Wishalia works the same, with no image.

## The « Image » page

Each item of a list has a small pencil over the corner of its image (a « + » on the empty frame of
an item without one). Its page has, in this order, every choice saved at once:

- **The image shown**, as the family sees it, and « Ne plus afficher d'image ».
- **Recadrer**: a square frame over the image (the thumbnails are square). It moves four ways, for
  every hand: drag it, tap where it should be (one tap, no dragging needed, WCAG 2.5.7), the arrow
  keys (Shift for bigger steps, + and − for its size), or the « Taille du cadre » slider. « Garder
  l'image entière » removes the frame. Framing needs JavaScript; everything else on the page works
  without it.
- **Les images de la page**: the images found on the page of the link, and the owner's own, to
  choose from. While the worker is still reading the page, the page says so.
- **Ajouter votre image**, three ways, each one kept as the owner's own image and shown at once:
  - **« Choisir une image »**: a photo from the phone (or the camera) or a picture from the computer.
  - **Pasting** an image copied elsewhere (a screenshot, « Copier l'image » on a site): Ctrl+V (⌘+V
    on a Mac) anywhere on the page, or the clipboard button (« Coller l'image copiée » in its tip,
    where the browser can read the clipboard on demand; it asks first). Copied HTML gives its
    first image's address, a `data:` image becomes a file. An image can also be **dragged** onto the
    section, from the computer or another tab.
  - **« Ou l'adresse d'une image »**: an `http(s)` address typed or pasted (a paste in the empty
    field fetches it at once). The API fetches it **through the same SSRF guard as the worker**
    (below), so an address on the local network, the cluster or a non-standard port is refused
    (`url_refused`); an image that is not read whole in 10 seconds gives `url_unreachable`. Twenty
    addresses a minute per owner at most. The address itself is not kept, not even in the history.

  JPEG, PNG, WebP, GIF, AVIF or HEIC, 10 MB at most, read from the bytes. A photo over 1.5 MB is
  made lighter on the device before it leaves (2 048 px on its longest side, JPEG): quicker on a
  weak connection, and the browser drops its EXIF data on the way. While an image is added, **a
  progress bar** shows it, the image beside it: the share sent when the browser knows it (« Envoi de
  l'image… 42 % »), then a moving bar while the server keeps it (« Enregistrement de l'image… ») or
  fetches it (« Récupération de l'image sur le site… »); a screen reader hears each step once. The
  same bar shows on the page of a list's own image. Adding a new image replaces the previous one.
  « Retirer votre image » erases it for good (the file too): the item goes back to the page's first
  image at once, and Wishalia reads the link again for fresh ones (without a link, the item has no
  image). « Ne plus afficher d'image » only hides it, to choose it again later.

Every change writes an `image_changed` entry to the item's history (owner only).

## Opening the images big

On the owner's lists, in the preview and on the family's page, a click (or a tap) on an item's image
opens it big, in the page: the image shown first, whole (not framed), then the item's other images,
in the order of the page they come from. A corner of the thumbnail says how many there are. An item
whose owner chose « Ne plus afficher d'image » opens nothing.

![The images of an item, opened big on a computer](images/app-gallery.png)

- **Moving from one to the next**: the arrow buttons (an arrow, its name in a tip on hover and on
  keyboard focus), a dot for each image, the ← and → keys (Début and Fin for the first and the
  last), or a swipe on a touch screen. It goes round at both ends.
- **Closing**: the cross, Échap, or a click (a tap) outside the frame. The focus goes back to the
  image that opened it.
- **For everyone**: a real modal dialog, named after the item, that keeps the focus inside while it
  is open; each image says its place to a screen reader (« Lampe de lecture en laiton, image 2 sur
  4 »), and the place is read again when it changes. The buttons are 48 px, the dots 32 px.
- **Light**: nothing big is fetched before it opens; then only the image shown and its two
  neighbours. Without JavaScript, the image is a plain link to its big version.

![The same on a phone, in dark mode](images/public-gallery-dark.png)

The owner and the guests get the same images: signed paths only, never where a file is, and nothing
about who gave what. At most eight images open together, the one shown included.

![A Christmas list on a phone, in dark mode, with the images of its items](images/app-list-christmas-dark.png)

## The page's images

When the worker reads the page of a link ([Enrichment](enrichment.md)), it also collects the links of
its images, best first: the product's own (`image` of the JSON-LD `Product`), the sharing image
(`og:image`, `twitter:image`, `image_src`), then the photos of the page (`<img>`, leaving out logos,
icons, sprites, SVG and anything declared under 120 px). It tries eight links at most and keeps four
images at most.

An Amazon page has neither and starts with banners and ads, so the worker reads Amazon's own
product photos instead: the photo shown big (`#landingImage`, or `#imgBlkFront` for a book) in its
largest size (`data-old-hires`, the biggest of `data-a-dynamic-image`), then the gallery (one link
per photo, its `hiRes` size); without a gallery, the product thumbnails of the page at 1500 px.
Only Amazon's product photos (`/images/I/`) are taken, never a banner, a logo, an ad or a video,
and never the same photo twice.

Each one is:

- fetched with **the same guard as the page** (public addresses only, checked after the DNS answer
  and at every redirect, standard ports, 10 seconds), and 10 MB at most. The guard lives in
  `@wishalia/storage` (`fetchImage`), shared by the worker and by the API for an address the owner
  gives;
- read again **from its bytes**: only a real JPEG, PNG, WebP, GIF, AVIF or HEIC is kept, never SVG
  (it can carry scripts) and never what the site's `Content-Type` claims;
- at least 120 px on each side when its size is known, and 50 megapixels at most;
- stored under a random key, on the volume or in the bucket.

The item shows the first one, unless the owner chose their own: a later run (a new link, or
« Recharger ») replaces the
page's images, and keeps the owner's. When the images arrive, an `image_changed` entry is written to
the history. Items that already had a link when images came in are read once more, for their images
only (the owner's title and price stay).

## How the images are served

```
browser ──/img/<signature>/<options>/<source>.webp──▶ web-app / web-public ──▶ cache ──▶ imgproxy ──▶ volume or bucket
```

- The API never gives a browser the place of a file. It gives **signed paths** (HMAC-SHA256 with
  `IMGPROXY_KEY` and `IMGPROXY_SALT`) for three sizes: `small` (192 px square), `medium` (480 px
  square), both framed, and `large` (1 200 px, whole, to frame it). A browser cannot ask for another
  file or another size: imgproxy refuses what the API did not sign, and the frontends refuse any path
  that does not look signed before asking imgproxy.
- The two frontends pass imgproxy's answer on under `/img/`, on their own host: the CSP keeps
  `img-src 'self'` (plus `data:`, and `blob:` on the management app for the image being added,
  shown from the device), and imgproxy and the files stay inside the cluster. A path names a file that
  never changes, so the browsers keep it for a year.
- imgproxy only reads the image files (`local:///` under the volume, mounted read-only, or
  `s3://<bucket>/`), never a URL, at most 10 MB and 50 megapixels, turns photos the
  right way, and drops their metadata (EXIF, where a photo was taken) from what it sends.
- The images are WebP, which every browser of the last years reads.
- The frontends wait 30 s at most for the cache or imgproxy to start answering, then pass the image
  on as it comes, however long that takes: a slow connection never gets half an image. imgproxy
  itself gives a file 20 s to come from the volume or the bucket, and a thumbnail 30 s in all
  (`images.imgproxy.downloadTimeout`, `timeout`): its own 5 and 10 s cut photos of a few MB on a
  slow disk.

### The thumbnail cache

Making a thumbnail means reading the whole photo (often several MB) from the volume or the bucket,
then resizing it. Without a cache, imgproxy does it again for every size, on every new device or
browser. On a slow disk (Garage on NFS, a Raspberry Pi's card) lists then fill in slowly, and a
size that takes too long fails.

So the chart puts a cache in front of imgproxy (`images.cache.enabled`, on by default): nginx
(unprivileged, read-only root), inside the cluster only, that keeps each thumbnail it passed on.

- A path names a file that never changes and a size, signed: what the cache keeps is never stale,
  and it keeps it a year, or until room runs out (`images.cache.maxSize`, 1 GB, the least used
  first). A thumbnail is 10 to 80 kB.
- Only whole answers are kept: an error, a refusal of imgproxy or a cut answer is asked again next
  time. Several people opening the same list at once make each size once (`proxy_cache_lock`).
- The cache only passes `GET` on, and imgproxy still checks every signature. A NetworkPolicy lets
  in the two frontends, and the API and the worker; imgproxy then only lets in the cache.
- **Warm-up**: as soon as an image is kept (sent, fetched from an address, a list's own) or framed
  again, the API asks the cache for its three sizes, in the background (`IMAGE_CACHE_URL`). The
  worker does the same for the page's images: the size the owner chooses from for each one, every
  size for the one shown. One at a time, so that a burst of images never takes all of imgproxy.
  Nobody opening the list waits for them.
- Where it keeps them: by default the node's disk (an `emptyDir`), made again when the pod moves.
  `images.cache.persistence.enabled` keeps them on a volume, better a local one (k3s:
  `local-path`): they are only copies, losing them costs a slower first view.

`curl -sI` on a thumbnail from inside the cluster shows `X-Cache: HIT` once the cache has it.

The images say nothing about who gave what: the guests get the same signed paths as the owner, and
no image is ever a contribution data.

## Where the files live

| `images.storage`   | What it needs                                                                                                                                                 | Fits                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `volume` (default) | A PersistentVolumeClaim, created by the chart (`images.persistence.size`, `storageClass`) or yours (`images.persistence.existingClaim`). Nothing else to run. | A homelab, one node or a shared file system (NFS, Ceph). |
| `s3`               | An S3-compatible bucket (MinIO, Garage, a cloud bucket), its endpoint and its keys. Or Garage deployed by the chart (`images.garage.enabled`), see below.     | Several nodes, or a bucket you already back up.          |

On a volume, the API and the worker write the files and imgproxy mounts it read-only, at
`/data/images` in the three pods. A `ReadWriteOnce` volume (most storage classes) can only be
mounted on one node: the chart then keeps the API, the worker and imgproxy on the API's node (a
`podAffinity`, unless you set `affinity` yourself). With a `ReadWriteMany` volume they may run
anywhere. The claim the chart creates is kept on `helm uninstall`: the photos the family sent are not
lost with a release. A file is written beside its place and then renamed, so imgproxy never reads
half of one.

### A bucket deployed with the chart: Garage

Without an S3 service of your own, the chart can run [Garage](https://garagehq.deuxfleurs.fr) beside
Wishalia: `images.storage: s3`, `images.garage.enabled: true`, and `images.s3.endpoint` left empty
(the chart points it at Garage). MinIO is not offered: its community edition is no longer
maintained, with no new images or security fixes.

- One node (`garage server --single-node`, `replication_factor = 1`), as a StatefulSet with its
  volume (`images.garage.persistence`, 10 GiB, or your `existingClaim`), kept on `helm uninstall`.
  The volume is the copy to back up.
- Garage makes the bucket (`images.s3.bucket`) and its key at its first start, from
  `existingSecret`. The key must be in Garage's format:

  ```sh
  kubectl -n wishalia create secret generic wishalia-secrets \
    --from-literal=S3_ACCESS_KEY="GK$(openssl rand -hex 16)" \
    --from-literal=S3_SECRET_KEY="$(openssl rand -hex 32)" \
    --from-literal=GARAGE_RPC_SECRET="$(openssl rand -hex 32)" \
    --from-literal=IMGPROXY_KEY="$(openssl rand -hex 32)" \
    --from-literal=IMGPROXY_SALT="$(openssl rand -hex 32)" \
    --from-literal=AUTH_SECRET="$(openssl rand -base64 32)"
  ```

- Inside the cluster only: a NetworkPolicy lets in the API and the worker (which write) and imgproxy
  (which reads), on the S3 port. Its administration API has no token, so it only answers the
  probes (`/health`).

#### Garage on a network disk

Garage keeps two things: the files' blocks (`data_dir`) and its metadata, a SQLite database of
which blocks make which file (`metadata_dir`). Garage's documentation wants the metadata on a fast
disk, and Garage always runs SQLite in WAL mode, which SQLite's own documentation says does not
work over a network file system. On NFS every write waits for the server, and Garage stalls whole
while it writes (uploads time out, reading stops). Put the metadata on a local, fast volume, the
files staying where they are:

```yaml
images:
  garage:
    metadata:
      persistence:
        enabled: true
        storageClass: local-path # k3s; any class of a disk of the node
        size: 1Gi
```

- An existing Garage moves at its next start, once: while the new volume is empty, an init
  container copies the metadata folder of the data volume there (Garage being stopped), then
  Garage uses the new one. The old folder stays in the data volume, untouched: to go back, turn the
  option off (what was sent meanwhile is then lost). Take a snapshot of the data volume before.
- A local volume ties Garage to its node: the pod starts again only there. The metadata is small
  (a few MB for thousands of images); back it up with the data volume.

#### Its console: Garage UI

`images.garage.ui.enabled: true` adds [Garage UI](https://github.com/Noooste/garage-ui), a web
console for this Garage: browse and preview the images in the bucket, see its key and the node's
state. It is off by default.

- It needs Garage's administration token: `GARAGE_ADMIN_TOKEN` in `existingSecret`
  (`openssl rand -hex 32`). Garage then accepts administration with that token, from the console
  only (NetworkPolicy).
- **Sign-in**: with your OIDC provider (`images.garage.ui.oidc`, its client secret in
  `existingSecret` as `GARAGE_UI_OIDC_CLIENT_SECRET`, redirect URI
  `https://<images.garage.ui.host>/auth/oidc/callback`), or else the page asks for the admin token.
  With OIDC, garage-ui needs to know who may sign in, or it does not start: give it in
  `images.garage.ui.env`, the claim listing a person's groups and the groups allowed in. Everyone
  else is refused, even when the provider lets them through; those who get in may do everything.
  The chart asks for the scopes `openid`, `profile` and `email` (`images.garage.ui.oidc.scopes`):
  the groups claim must come with one of them, which `profile` does with Authentik.

  ```yaml
  images:
    garage:
      ui:
        env:
          GARAGE_UI_AUTH_OIDC_ROLE_ATTRIBUTE_PATH: groups
          GARAGE_UI_AUTH_OIDC_ADMIN_ROLES: garage-admins # comma-separated
  ```

- **Reaching it**: `images.garage.ui.host` gives it its own host on the ingress (the chart's
  `ingress.className` and `ingress.annotations`, TLS secret `images.garage.ui.tlsSecretName`).
  Without a host, it stays inside the cluster:
  `kubectl -n wishalia port-forward svc/<release>-wishalia-garage-ui 8080`.
- The console sees only the images, never any contribution. Deleting a file there removes it
  from the item that shows it.

Changing from one to the other does not move the files: the page images come back with the next
enrichment of each item, the photos the owner sent and the lists' own pictures have to be copied
over (same keys, `wishes/...` and `lists/...`).

## Unused files

Now and then (every 6 hours by default) the worker looks over the volume or the bucket and removes
the files that no image names any more (and, under `lists/`, the lists' own pictures no list
names any more, see [Pictures of the lists](list-pictures.md)): a write cut halfway (the worker or the API stopped between
the file and its row), a removal that failed (the bucket was away when the owner changed their
photo, or when a deleted wish's files were removed in the background, see
[Archiving and deleting](archive-delete.md)), a file left half written on the volume. The images an item shows, the photos the owner sent
and the page's images they can still choose all have their row: they are never touched. A file
younger than a day is spared, so an upload being saved or a page being read is never hit.

| Setting                                     | Chart                          | Default |
| ------------------------------------------- | ------------------------------ | ------- |
| `IMAGE_CLEANUP_INTERVAL_HOURS` (`0`: never) | `images.cleanup.intervalHours` | `6`     |
| `IMAGE_CLEANUP_GRACE_HOURS` (1 at least)    | `images.cleanup.graceHours`    | `24`    |

The first sweep runs 5 minutes after the worker starts. It reads the files a thousand at a time (a
`ListObjectsV2` on S3: the bucket's key needs to list it, which Garage's and MinIO's bucket keys
can), with one query per thousand. Several workers may sweep at once: a removal is the same from
each. The worker logs what it removed, and [Monitoring](monitoring.md) counts it.

## Set-up

| Where              | What                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chart              | `images.enabled: true`, then `images.persistence.*` for a volume, or `images.storage: s3` and `images.s3.endpoint` (and `region`, `bucket`), or `images.storage: s3` and `images.garage.enabled: true` for a bucket deployed with the chart. The chart deploys imgproxy, internal only. See [Chart values](chart-values.md). |
| `existingSecret`   | `IMGPROXY_KEY`, `IMGPROXY_SALT`: hex, 32 characters or more each (`openssl rand -hex 32`). With S3, also `S3_ACCESS_KEY`, `S3_SECRET_KEY`; with Garage, also `GARAGE_RPC_SECRET`, and the key in Garage's format (above).                                                                                                    |
| The bucket         | Created by the worker when it is missing, if its keys may. Only the API and the worker write in it; imgproxy reads it. Nothing in it is public.                                                                                                                                                                              |
| Without Kubernetes | Set the variables of [Configuration](configuration.md#images) on the API, the worker and the frontends (`IMGPROXY_URL`). `docker compose up` starts Garage and imgproxy with local keys.                                                                                                                                     |

The API refuses to start when the image settings are only half set, and lists what is missing.
